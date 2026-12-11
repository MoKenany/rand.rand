module "vpc" {
  source       = "./modules/vpc"
  project_name = var.project_name
  vpc_cidr     = var.vpc_cidr
}

module "security" {
  source              = "./modules/security"
  project_name        = var.project_name
  vpc_id              = module.vpc.vpc_id
  vpc_cidr            = var.vpc_cidr
  allowed_cidr_blocks = var.allowed_cidr_blocks
  grafana_nodeport    = var.grafana_nodeport
  prometheus_nodeport = var.prometheus_nodeport
}

module "s3" {
  source       = "./modules/s3"
  project_name = var.project_name
}

module "iam" {
  source       = "./modules/iam"
  project_name = var.project_name
  bucket_arn   = module.s3.bucket_arn
}

module "ec2" {
  source                = "./modules/ec2"
  project_name          = var.project_name
  instance_type         = var.instance_type
  worker_instance_type  = var.worker_instance_type
  key_name              = var.key_name
  public_subnet_ids     = module.vpc.public_subnet_ids
  master_sg_id          = module.security.master_sg_id
  worker_sg_id          = module.security.worker_sg_id
  cluster_sg_id         = module.security.cluster_sg_id
  instance_profile_name = module.iam.instance_profile_name
}

module "rds" {
  source             = "./modules/rds"
  project_name       = var.project_name
  private_subnet_ids = module.vpc.private_subnet_ids
  rds_sg_id          = module.security.rds_sg_id
  db_name            = var.db_name
  db_username        = var.db_username
  db_password        = var.db_password
}

module "alb" {
  source             = "./modules/alb"
  project_name       = var.project_name
  vpc_id             = module.vpc.vpc_id
  public_subnet_ids  = module.vpc.public_subnet_ids
  alb_sg_id          = module.security.alb_sg_id
  worker_instance_id = module.ec2.worker_id
  ingress_nodeport   = var.ingress_nodeport
}