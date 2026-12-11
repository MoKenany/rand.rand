#!/usr/bin/env bash
# Installs / updates the monitoring stack in the "monitoring" namespace.
# Separate from the application Jenkins pipeline and rollback.sh on purpose.
#
# Usage (from the repository root):
#   read -rsp "Grafana admin password: " GRAFANA_ADMIN_PASSWORD; echo
#   export GRAFANA_ADMIN_PASSWORD
#   ./k8s/monitoring/install.sh            # asks before applying
#   ASSUME_YES=1 ./k8s/monitoring/install.sh   # no prompt
#   unset GRAFANA_ADMIN_PASSWORD
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NS=monitoring
GRAFANA_NODEPORT=32000
PROMETHEUS_NODEPORT=32090

die() { echo "ERROR: $*" >&2; exit 1; }

command -v kubectl >/dev/null 2>&1 || die "kubectl is not installed or not in PATH."

if [[ -z "${GRAFANA_ADMIN_PASSWORD:-}" ]]; then
  echo "Set GRAFANA_ADMIN_PASSWORD before running this script." >&2
  echo 'Example: read -rsp "Grafana admin password: " GRAFANA_ADMIN_PASSWORD; echo; export GRAFANA_ADMIN_PASSWORD' >&2
  exit 1
fi
[[ ${#GRAFANA_ADMIN_PASSWORD} -ge 8 ]] || die "Use a Grafana admin password of at least 8 characters."

# 1) Make sure we are talking to the intended cluster.
CONTEXT="$(kubectl config current-context 2>/dev/null || true)"
[[ -n "$CONTEXT" ]] || die "No current kubectl context. Check your kubeconfig."
kubectl get nodes -o wide || die "Cannot reach the cluster with context '$CONTEXT'."
echo
echo "kubectl context: $CONTEXT"
if [[ "${ASSUME_YES:-0}" != "1" ]]; then
  read -rp "Apply the monitoring stack to this cluster? [y/N] " answer
  [[ "$answer" =~ ^[Yy]$ ]] || die "Aborted by user."
fi

# 2) The app Services are type LoadBalancer, so each one also gets a random
#    NodePort. Stop early if one of them already took 32000 or 32090.
for port in "$GRAFANA_NODEPORT" "$PROMETHEUS_NODEPORT"; do
  owner="$(kubectl get svc -A -o jsonpath='{range .items[*]}{.metadata.namespace}/{.metadata.name}{" "}{.spec.ports[*].nodePort}{"\n"}{end}' \
    | awk -v p="$port" '{for (i=2; i<=NF; i++) if ($i == p) print $1}' \
    | grep -v "^${NS}/" || true)"
  if [[ -n "$owner" ]]; then
    die "NodePort $port is already used by: $owner. Free it (or change the nodePort and the Terraform variable) before installing."
  fi
done

# Remember what already existed, so changed config can be picked up.
had_prometheus=0; had_grafana=0
kubectl -n "$NS" get deployment prometheus >/dev/null 2>&1 && had_prometheus=1
kubectl -n "$NS" get deployment grafana >/dev/null 2>&1 && had_grafana=1

# 3) Namespace and Grafana admin Secret (never stored in Git).
kubectl apply -f "${SCRIPT_DIR}/namespace.yaml"
kubectl -n "$NS" create secret generic grafana-admin \
  --from-literal=admin-user=admin \
  --from-literal=admin-password="${GRAFANA_ADMIN_PASSWORD}" \
  --dry-run=client -o yaml | kubectl apply -f -

# 4) Monitoring resources only.
for f in prometheus-rbac prometheus-config prometheus-rules node-exporter \
         kube-state-metrics blackbox-exporter prometheus grafana-dashboards grafana; do
  kubectl apply -f "${SCRIPT_DIR}/${f}.yaml"
done

# 5) Prometheus has no reload API (by design) and Grafana reads its admin
#    password and datasource only at start, so restart them on updates.
#    Prometheus data is in emptyDir: a restart clears the stored history.
if [[ $had_prometheus -eq 1 ]]; then
  kubectl -n "$NS" rollout restart deployment/prometheus
fi
if [[ $had_grafana -eq 1 ]]; then
  kubectl -n "$NS" rollout restart deployment/grafana
fi

kubectl rollout status daemonset/node-exporter -n "$NS" --timeout=180s
kubectl rollout status deployment/kube-state-metrics -n "$NS" --timeout=180s
kubectl rollout status deployment/blackbox-exporter -n "$NS" --timeout=180s
kubectl rollout status deployment/prometheus -n "$NS" --timeout=180s
kubectl rollout status deployment/grafana -n "$NS" --timeout=180s

echo
echo "Monitoring resources applied."
kubectl get pods,svc -n "$NS" -o wide

if ! kubectl get deployment metrics-server -n kube-system >/dev/null 2>&1; then
  echo
  echo "NOTE: metrics-server was not found. HPA and 'kubectl top' require metrics-server."
  echo "Prometheus does not replace metrics-server. Ask the Kubernetes owner to verify/install it."
fi

if ! kubectl get svc ingress-nginx-controller -n ingress-nginx >/dev/null 2>&1; then
  echo
  echo "NOTE: ingress-nginx-controller Service not found; the 'ingress-web' and 'ingress-api' availability checks will show as down."
fi

echo
echo "Grafana:    http://<WORKER_PUBLIC_IP>:${GRAFANA_NODEPORT}   (user: admin)"
echo "Prometheus: http://<WORKER_PUBLIC_IP>:${PROMETHEUS_NODEPORT}"
echo "Only reachable from the IPs in Terraform allowed_cidr_blocks (/32)."
echo "Check Prometheus -> Status -> Targets: all jobs should be UP within ~1 minute."
