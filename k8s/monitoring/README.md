# Monitoring – Prometheus and Grafana

## Files

| File | Contents |
|---|---|
| `namespace.yaml` | `monitoring` namespace |
| `prometheus-rbac.yaml` | ServiceAccount + read-only ClusterRole (service discovery, kubelet metrics) |
| `prometheus-config.yaml` | Scrape jobs |
| `prometheus-rules.yaml` | Alert rules |
| `prometheus.yaml` | Prometheus Deployment + NodePort Service (32090) |
| `node-exporter.yaml` | Node Exporter DaemonSet (Master and Worker) |
| `kube-state-metrics.yaml` | kube-state-metrics + its RBAC |
| `blackbox-exporter.yaml` | Blackbox Exporter for HTTP availability checks |
| `grafana.yaml` | Grafana Deployment, datasource/dashboard provisioning, NodePort Service (32000) |
| `grafana-dashboards.yaml` | The three dashboards (JSON in a ConfigMap) |
| `install.sh` | Installs or updates everything above |

## Scrape jobs

| Job | Target | Notes |
|---|---|---|
| `prometheus` | itself | |
| `node-exporter` | `<node InternalIP>:9100` | hostNetwork; Master↔Worker traffic is allowed by the cluster SG |
| `kubelet-cadvisor` | `https://<node InternalIP>:10250/metrics/cadvisor` | ServiceAccount token; kubeadm kubelet certificate is self-signed, so TLS verification is skipped. Only 4 metrics are kept |
| `kube-state-metrics` | `kube-state-metrics.monitoring:8080` | Watches only the resources its ClusterRole allows |
| `ecommerce-pods` | annotated, Running pods in `ecommerce`, port 9000 | `service` label = Pod `app` label |
| `blackbox-http` | in-cluster Service URLs | web, 5 APIs, plus `ingress-nginx-controller` → `/` and `/api/product/products` |

## Resource budget

| Component | Requests | Limits |
|---|---:|---:|
| Prometheus | 100m CPU / 256 MiB | 500m CPU / 640 MiB |
| Grafana | 50m CPU / 128 MiB | 250m CPU / 256 MiB |
| kube-state-metrics | 25m CPU / 64 MiB | 150m CPU / 128 MiB |
| Blackbox Exporter | 10m CPU / 32 MiB | 100m CPU / 64 MiB |
| Node Exporter (per node) | 25m CPU / 32 MiB | 100m CPU / 64 MiB |

Prometheus stores data in an `emptyDir` (2 GiB cap, 3-day / 1 GB retention). History is lost when the Pod is recreated, including when `install.sh` is re-run. Export dashboard screenshots or CSVs for test evidence before re-running it.

## Security notes

- Prometheus has no login; Grafana requires the `admin` password from the `grafana-admin` Secret. Both NodePorts must stay limited to `allowed_cidr_blocks` (/32 addresses).
- `--web.enable-lifecycle` is deliberately off, so nobody can stop or reload Prometheus over HTTP. To apply a config change: `kubectl -n monitoring rollout restart deployment/prometheus`.
- Application metrics are on port 9000 inside the cluster only. The Ingress forwards `/api/<service>/<path>` to port 8000, so `/api/product/metrics` returns 404.
- All monitoring containers run as non-root (Node Exporter, Prometheus, kube-state-metrics, Blackbox Exporter).
- No database credentials are used anywhere in the monitoring stack.

## Install / update

```bash
read -rsp "Grafana admin password: " GRAFANA_ADMIN_PASSWORD; echo
export GRAFANA_ADMIN_PASSWORD
./k8s/monitoring/install.sh          # ASSUME_YES=1 to skip the confirmation
unset GRAFANA_ADMIN_PASSWORD
```

To change the Grafana password later, run the script again with the new value; it restarts Grafana.

## Verify

```bash
kubectl get pods,svc,ds -n monitoring -o wide
kubectl -n monitoring logs deployment/prometheus | tail
kubectl -n monitoring logs deployment/grafana | grep -i -E "provision|error" | tail
```

Prometheus → **Status → Targets**: every job UP. Prometheus → **Alerts**: rules loaded (none firing in a healthy cluster). Grafana → **Dashboards → E-Commerce**: three dashboards with data.

Quick checks from inside the cluster:

```bash
kubectl -n ecommerce exec deploy/search -- python -c "import urllib.request;print(urllib.request.urlopen('http://localhost:9000/metrics').read()[:300])"
```

## Using the dashboards as test evidence

- **NFR-01 (p95 ≤ 500 ms):** Application dashboard → "p95 latency, all services" with the time range set to the load-test window.
- **NFR-03 (CPU/memory):** Kubernetes dashboard → pod CPU / memory panels.
- **NFR-04 (availability ≥ 99%):** Application dashboard → "Availability over selected range" for the test period (checks every 30 s).
- **NFR-08 (scaling):** Kubernetes dashboard → "Pod CPU vs request" next to "HPA replicas" during the load test.

## Troubleshooting

| Symptom | Check |
|---|---|
| `ecommerce-pods` targets missing | The pods were built from the instrumented code (`prometheus-client` in requirements) and have the three `prometheus.io/*` annotations |
| `ecommerce-pods` DOWN | `kubectl -n ecommerce logs <pod>`; port 9000 must not be used by anything else in the container |
| `kubelet-cadvisor` 401/403 | `kubectl auth can-i get nodes/metrics --as=system:serviceaccount:monitoring:prometheus` should say `yes` |
| `node-exporter` on Master missing | Node taints vs DaemonSet tolerations |
| `ingress-*` blackbox checks down | ingress-nginx is installed by hand; check `kubectl -n ingress-nginx get svc ingress-nginx-controller` |
| Grafana has no dashboards | `kubectl -n monitoring exec deploy/grafana -- ls -R /etc/grafana/provisioning` must show `datasources/` and `dashboards/` |
| Grafana panels empty | Targets UP in Prometheus; datasource URL `http://prometheus.monitoring.svc.cluster.local:9090` |
| `install.sh` says a NodePort is taken | An app `LoadBalancer` Service got 32000/32090 at random; free it or change the port here and in Terraform |
| HPA / `kubectl top` not working | metrics-server (separate from Prometheus) |

## Not included

- **Alertmanager receivers** (email/Slack): needs an approved destination and credentials.
- **RDS metrics:** needs a dedicated least-privilege database monitoring role from the database owner. Do not reuse the application password.
- **ingress-nginx metrics** (port 10254): needs a change to the hand-installed ingress-nginx controller, which is outside this monitoring change.
- **Persistent Prometheus storage:** add a PersistentVolume only after checking the cluster's StorageClass and disk.

## Cleanup

```bash
kubectl delete namespace monitoring
kubectl delete clusterrole prometheus-discovery kube-state-metrics
kubectl delete clusterrolebinding prometheus-discovery kube-state-metrics
```
