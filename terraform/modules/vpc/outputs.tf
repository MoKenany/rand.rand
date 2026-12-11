output "vpc_id" {
  value = aws_vpc.ecommerce_vpc.id
}

output "public_subnet_ids" {
  value = [
    aws_subnet.ecommerce_public_subnet_1.id,
    aws_subnet.ecommerce_public_subnet_2.id
  ]
}

output "private_subnet_ids" {
  value = [
    aws_subnet.ecommerce_private_subnet_1.id,
    aws_subnet.ecommerce_private_subnet_2.id
  ]
}