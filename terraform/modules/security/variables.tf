variable "project_name" {
  type = string
}

variable "vpc_id" {
  type = string
}

variable "vpc_cidr" {
  type = string
}

variable "allowed_cidr_blocks" {
  type = list(string)
}

variable "grafana_nodeport" {
  type = number
}

variable "prometheus_nodeport" {
  type = number
}