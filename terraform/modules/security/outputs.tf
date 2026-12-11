output "alb_sg_id" {
  value = aws_security_group.ecommerce_alb_sg.id
}

output "master_sg_id" {
  value = aws_security_group.ecommerce_master_sg.id
}

output "worker_sg_id" {
  value = aws_security_group.ecommerce_worker_sg.id
}

output "cluster_sg_id" {
  value = aws_security_group.ecommerce_cluster_sg.id
}

output "rds_sg_id" {
  value = aws_security_group.ecommerce_rds_sg.id
}