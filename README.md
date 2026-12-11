# Automated E-Commerce Deployment Platform

A multi-service e-commerce platform deployed on AWS with infrastructure as code, containerization, CI/CD, Kubernetes and monitoring.

## Architecture

![Architecture](Documentation/architecture.png)

**Request flow:** Users → Internet Gateway → ALB → ingress controller on the Worker (NodePort 30080) → services → RDS PostgreSQL.

**CI/CD flow:** GitHub → Jenkins (container on the Worker node) → Docker Hub → `kubectl apply` on the cluster.

## Infrastructure (Terraform)

The AWS infrastructure is provisioned with Terraform, split into modules.

### What it creates (us-east-1)

- **VPC:** 2 public + 2 private subnets across 2 AZs, Internet Gateway
- **EC2:** Master (t3.medium, Kubernetes control plane) and Worker (t3.large, app services, Jenkins, Prometheus, Grafana), Ubuntu 22.04
- **RDS:** PostgreSQL 16 in private subnets, reachable from the EC2 nodes only
- **ALB:** HTTP 80, forwards to the Worker on NodePort 30080 (ingress controller)
- **S3:** versioned private bucket, accessed by the EC2 nodes through an IAM Role (no access keys)
- **Security Groups:** least privilege. SSH, kubectl, Jenkins, Grafana and Prometheus are open only to `allowed_cidr_blocks`. A shared cluster security group allows all traffic between the Master and the Worker.

### Structure

```
terraform/
├── main.tf, variables.tf, outputs.tf, provider.tf
├── terraform.tfvars.example
└── modules/  vpc | security | ec2 | rds | s3 | iam | alb
```

### Usage

```bash
cd terraform
cp terraform.tfvars.example terraform.tfvars   # set key_name, db_password, allowed_cidr_blocks
terraform init
terraform plan
terraform apply
terraform output      # IPs, RDS endpoint, ALB URL, S3 bucket name
terraform destroy     # when finished, to avoid AWS costs
```

### Ports

| Service | Port | Open to |
|---|---|---|
| Ingress controller (ALB target) | 30080 (Worker) | ALB, and allowed IPs for direct tests |
| Jenkins | 8080 (Worker) | allowed IPs |
| Grafana | 32000 (Worker) | allowed IPs |
| Prometheus | 32090 (Worker) | allowed IPs |
| Kubernetes API | 6443 (Master) | VPC and allowed IPs |
| SSH | 22 (Master, Worker) | allowed IPs |
| PostgreSQL | 5432 (RDS) | Master and Worker only |

### Notes

- Pre-requisite: an EC2 key pair named `ecommerce-key` must exist in us-east-1.
- To give a team member access, add their public IP (`curl ifconfig.me`) to `allowed_cidr_blocks` in `terraform.tfvars` and run `terraform apply`. Do not edit Security Groups manually in the console: the next `apply` overwrites manual changes.
- Public IPs change after a `destroy` + `apply` (or after stopping/starting an instance). Use `terraform output` for the current values.
- After `destroy` + `apply`, the RDS endpoint and the Master IP change, so the `database` ExternalName Service and the Jenkins `kubeconfig` credential must be updated. ingress-nginx and Jenkins must also be reinstalled.
- Only one person runs apply/destroy (the state file is local).
- `terraform.tfvars`, `*.tfstate` and `*.pem` are git-ignored and must never be committed.


## Docker & Docker Compose

### Services

Each service lives in its own folder under `services/` with its own `Dockerfile`:

| Service | Folder | Container port |
|---|---|---|
| product | `services/product` | 8000 |
| user | `services/user` | 8000 |
| order | `services/order` | 8000 |
| payment | `services/payment` | 8000 |
| search | `services/search` | 8000 |
| web (Vite front-end) | `services/web` | 8080 |

The backend services are Python services (`main.py` + `requirements.txt`). The `web` service is a Vite front-end.

### Images

Jenkins builds one image per service and pushes them all to a single Docker Hub repository, using the service name and the Jenkins build number as the tag:

```
<dockerhub-user>/nova-ecommerce:<service>-<build-number>
# example: <dockerhub-user>/nova-ecommerce:product-12
```

The Docker Hub repository must be **public** so the cluster can pull the images without an image pull secret.

### Docker on the nodes

Docker Engine (`docker.io` from the Ubuntu repositories) is installed on the Worker so Jenkins can build images there. Kubernetes keeps using `containerd`; it is put on hold so installing Docker does not upgrade or replace it:

```bash
sudo apt-mark hold containerd
sudo apt-get install -y docker.io
sudo usermod -aG docker ubuntu
```

### Docker Compose

`docker-compose.yml` runs the stack locally for development. In AWS the database is RDS, not a container.

## Kubernetes

### Cluster

- Master (control plane) and Worker nodes, provisioned with Ansible (kubeadm, containerd, Flannel).
- Application workloads run on the Worker in the `ecommerce` namespace.

### Manifests (`k8s/`)

| File | Purpose |
|---|---|
| `00-namespace.yaml` | `ecommerce` namespace |
| `03-database.yaml` | Service named `database` of type `ExternalName`, pointing at the RDS endpoint |
| `04-product.yaml` … `09-web.yaml` | Deployment + Service for product, user, order, payment, search and web |
| `10-ingress.yaml` | Two Ingress objects: one for `/api/*`, one for the web front-end |
| `11-hpa.yaml` | Horizontal Pod Autoscalers (require `metrics-server`) |

Notes:

- Each service is a Deployment (1 replica by default) with resource requests/limits sized for the Worker, plus readiness and liveness probes on `/`.
- The Services are declared as `LoadBalancer`; the cluster has no cloud load balancer controller, so `EXTERNAL-IP` stays `<pending>`. This is expected. External traffic enters through the ALB and the ingress controller.

### Database (RDS)

PostgreSQL runs on AWS RDS, not inside Kubernetes. The services connect with `postgresql://USER:PASSWORD@database:5432/DB`. The `database` Service is an `ExternalName` that resolves to the RDS endpoint, so no service had to be changed when moving from the in-cluster PostgreSQL to RDS. The old PostgreSQL Deployment and storage manifests were removed.

Database credentials are **not stored in the repository**. The `ecommerce-secrets` Secret (`POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `JWT_SECRET`) is created by the Jenkins pipeline from Jenkins credentials on every deploy.

### Ingress

The Ingress resources use `ingressClassName: nginx`, so the cluster runs **ingress-nginx** exposed as a NodePort on **30080** (the port the ALB forwards to). It is installed once by hand and is not managed by the pipeline:

```bash
kubectl apply -f https://raw.githubusercontent.com/kubernetes/ingress-nginx/controller-v1.15.1/deploy/static/provider/baremetal/deploy.yaml
kubectl -n ingress-nginx patch svc ingress-nginx-controller --type json \
  -p '[{"op":"replace","path":"/spec/ports/0/nodePort","value":30080}]'
kubectl -n ingress-nginx get pods,svc
```

The Ingress is split in two on purpose. The `/api/*` rules use `rewrite-target: /$2` to strip the `/api/<service>` prefix. That annotation applies to every path in the same Ingress object, so when the web rule (`/`) lived there too, every request for the front-end (including `/assets/*.js`) was rewritten to `/` and returned `index.html`, which left the page blank. The web rule now has its own Ingress without a rewrite.

Note: ingress-nginx is no longer actively developed upstream, and v1.15.1 lists Kubernetes up to 1.35 as tested. It worked on this cluster (Kubernetes 1.36), but it should be replaced by a maintained controller (for example Traefik or Gateway API) for anything beyond this project.

### Verification

```bash
kubectl get nodes
kubectl get pods -n ecommerce
kubectl get svc -n ecommerce
kubectl get ingress -n ecommerce
curl -s -o /dev/null -w "%{http_code}\n" http://<worker-ip>:30080/
```

## Ansible

Ansible is used to automate the preparation and configuration of the Kubernetes infrastructure across the master and worker EC2 instances.

### Ansible Directory Structure

```
ansible/
├── ansible.cfg
├── requirements.yml
├── inventory/
│   ├── hosts.ini
│   └── hosts.example.ini
├── group_vars/
│   └── all.yml
├── playbooks/
│   ├── site.yml
│   ├── prerequisites.yml
│   ├── control-plane.yml
│   └── worker.yml
└── roles/
    ├── common/
    ├── containerd/
    ├── kubernetes/
    ├── control_plane/
    ├── flannel/
    └── worker/
```

### Implemented Configuration

- **Common:** Updates package information, installs required system utilities, disables swap, loads kernel modules, configures networking parameters, and sets hostnames.
- **Containerd:** Installs and configures containerd as the Kubernetes container runtime, with `SystemdCgroup` enabled.
- **Kubernetes:** Configures the official Kubernetes APT repository and installs kubelet, kubeadm, and kubectl on the appropriate nodes.
- **Control Plane:** Initializes the Kubernetes control plane using kubeadm and configures the kubeconfig file.
- **Flannel:** Deploys Flannel as the cluster Pod network plugin using the `10.244.0.0/16` Pod network CIDR.
- **Worker:** Generates a temporary kubeadm join command and joins worker nodes to the cluster when they have not already joined.

### Deployment

1. Configure the Ansible inventory in `inventory/hosts.ini` with the master and worker private IP addresses.
2. Configure the required variables in `group_vars/all.yml`.
3. Ensure SSH connectivity and sudo privileges are available for both nodes.
4. Run the complete deployment from the Ansible directory:

```bash
cd ansible
ansible-playbook playbooks/site.yml
```

The main playbook orchestrates the deployment in the following order:

1. `prerequisites.yml`
2. `control-plane.yml`
3. `worker.yml`

### Verification

```bash
kubectl get nodes -o wide
kubectl get pods -A
ansible-playbook playbooks/site.yml --syntax-check
```

The deployment uses conditional tasks to avoid reinitializing an existing control plane or joining an already registered worker node.

**Security:** The actual inventory file containing server connection details is excluded from Git. Use `hosts.example.ini` as a template and never commit private SSH keys or sensitive credentials.

## CI/CD (Jenkins)

### Overview

Jenkins runs as a Docker container on the Worker node. A single declarative pipeline (`Jenkinsfile` in the repository root) builds the images, pushes them to Docker Hub and deploys them to the cluster, rolling back automatically if a deployment fails.

```
GitHub (main) → Jenkins → Docker Hub → kubectl apply → Kubernetes (ecommerce namespace)
```

### Pipeline stages

| Stage | What it does |
|---|---|
| Checkout | Pulls the latest commit from `main` |
| Docker Login | Logs in to Docker Hub with the `dockerhub-creds` credential |
| Build Images | Builds each service from `services/<name>` (sequentially, to limit RAM use on the Worker) |
| Push Images | Pushes `<user>/nova-ecommerce:<service>-<build>` to Docker Hub |
| Deploy to Kubernetes | Creates the namespace and the `ecommerce-secrets` Secret from Jenkins credentials, rewrites the image names in the manifests (in the workspace only), then runs `rollback.sh` |
| Verify | Prints the pods and services in the `ecommerce` namespace |

The pipeline polls GitHub every 2 minutes (`pollSCM`) and keeps the last 10 builds.

### Deploy and rollback (`rollback.sh`)

`rollback.sh` applies everything in `k8s/`, waits for each Deployment (`product user order payment search web`) with a 120 s timeout and, if one fails, runs `kubectl rollout undo` for that Deployment. It exits non-zero when any rollback happened, so the build is marked as failed.

The manifests in the repository reference placeholder images (`yousefzz/nova-ecommerce:<service>-v1`). During the deploy stage the pipeline replaces them, in the Jenkins workspace only, with the images it just built. The repository files are never modified by the pipeline.

### Jenkins credentials

Stored in Jenkins (Manage Jenkins → Credentials). The IDs must match exactly:

| ID | Kind | Content |
|---|---|---|
| `dockerhub-creds` | Username with password | Docker Hub username and an access token (Read & Write) |
| `kubeconfig` | Secret file | Cluster `admin.conf` copied from the Master |
| `db-password` | Secret text | RDS password |
| `jwt-secret` | Secret text | Random JWT signing secret (`openssl rand -hex 32`) |

None of these values are stored in the repository.

The kubeconfig uses the Master's **private** IP (`https://<master-private-ip>:6443`), because Jenkins runs inside the same VPC.

### Installing Jenkins on the Worker

```bash
docker volume create jenkins_home
docker run -d --name jenkins --restart unless-stopped -u root \
  -p 8080:8080 -p 50000:50000 \
  -v jenkins_home:/var/jenkins_home \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -v /usr/bin/docker:/usr/bin/docker \
  -e JAVA_OPTS="-Xmx1g" \
  jenkins/jenkins:lts-jdk21

# kubectl inside the Jenkins container
docker exec jenkins bash -c 'curl -fsSLo /usr/local/bin/kubectl "https://dl.k8s.io/release/$(curl -fsSL https://dl.k8s.io/release/stable.txt)/bin/linux/amd64/kubectl" && chmod +x /usr/local/bin/kubectl'

# first login password
docker exec jenkins cat /var/jenkins_home/secrets/initialAdminPassword
```

- The Docker socket is mounted so the pipeline can build images with the Worker's Docker.
- The JVM heap is capped at 1 GB because the Worker also runs the application, Prometheus and Grafana.
- Port 8080 is opened in the Worker's Security Group only for the allowed IPs, never to `0.0.0.0/0`.

### Creating the job

1. Jenkins → New Item → name `ecommerce-pipeline` → Pipeline.
2. Pipeline → Definition: **Pipeline script from SCM** → SCM: Git.
3. Repository URL: this repository. Branch specifier: `*/main`. Script path: `Jenkinsfile`.
4. Save → Build Now.

## Monitoring (Prometheus & Grafana)

TODO: team member to add this section.
