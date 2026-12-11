variable "project_name" {
  type = string
}

variable "instance_type" {
  type = string
}

variable "worker_instance_type" {
  type = string
}

variable "key_name" {
  type = string
}

variable "public_subnet_ids" {
  type = list(string)
}

variable "master_sg_id" {
  type = string
}

variable "worker_sg_id" {
  type = string
}

variable "instance_profile_name" {
  type = string
}

variable "cluster_sg_id" {
  type = string
}