output "worker_id" {
  value = aws_instance.ecommerce_worker.id
}

output "master_public_ip" {
  value = aws_instance.ecommerce_master.public_ip
}

output "worker_public_ip" {
  value = aws_instance.ecommerce_worker.public_ip
}

output "master_private_ip" {
  value = aws_instance.ecommerce_master.private_ip
}

output "worker_private_ip" {
  value = aws_instance.ecommerce_worker.private_ip
}