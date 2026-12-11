variable "region" {
  description = "AWS region"
  type        = string
  default     = "us-east-1"
}

variable "project_name" {
  type    = string
  default = "ecommerce"
}

variable "vpc_cidr" {
  type    = string
  default = "10.0.0.0/16"
}

variable "instance_type" {
  type    = string
  default = "t3.medium"
}

variable "worker_instance_type" {
  type    = string
  default = "t3.large"
}

variable "key_name" {
  type = string
}

variable "allowed_cidr_blocks" {
  type = list(string)

  validation {
    condition     = length(var.allowed_cidr_blocks) > 0
    error_message = "Most add at least one IP"
  }
}

variable "grafana_nodeport" {
  type    = number
  default = 32000
}

variable "prometheus_nodeport" {
  type    = number
  default = 32090
}

variable "db_name" {
  type    = string
  default = "ecommerce"
}

variable "db_username" {
  type    = string
  default = "ecommerce"
}

variable "db_password" {
  type      = string
  sensitive = true
}

variable "ingress_nodeport" {
  description = "NodePort بتاع الـ Ingress Controller على الـ worker "
  type        = number
  default     = 30080
}