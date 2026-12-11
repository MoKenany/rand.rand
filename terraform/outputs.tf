output "master_public_ip" {
  description = "SSH / Ansible"
  value       = module.ec2.master_public_ip
}

output "worker_public_ip" {
  description = "SSH / Ansible"
  value       = module.ec2.worker_public_ip
}

output "master_private_ip" {
  description = "kubeadm init/join"
  value       = module.ec2.master_private_ip
}

output "worker_private_ip" {
  value = module.ec2.worker_private_ip
}

output "grafana_url" {
  value = "http://${module.ec2.worker_public_ip}:${var.grafana_nodeport}"
}

output "prometheus_url" {
  value = "http://${module.ec2.worker_public_ip}:${var.prometheus_nodeport}"
}

output "jenkins_url" {
  value = "http://${module.ec2.worker_public_ip}:8080"
}

output "website_url" {
  description = "رابط الموقع عن طريق الـ ALB"
  value       = "http://${module.alb.dns_name}"
}

output "rds_endpoint" {
  description = "DB_HOST للـ pods"
  value       = module.rds.address
}

output "s3_bucket_name" {
  value = module.s3.bucket_name
}