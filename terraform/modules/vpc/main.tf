data "aws_availability_zones" "available" {
  state = "available"
}

resource "aws_vpc" "ecommerce_vpc" {
  cidr_block           = var.vpc_cidr
  enable_dns_hostnames = true
  enable_dns_support   = true

  tags = { Name = "${var.project_name}-vpc" }
}

resource "aws_internet_gateway" "ecommerce_igw" {
  vpc_id = aws_vpc.ecommerce_vpc.id

  tags = { Name = "${var.project_name}-igw" }
}

resource "aws_subnet" "ecommerce_public_subnet_1" {
  vpc_id                  = aws_vpc.ecommerce_vpc.id
  cidr_block              = "10.0.1.0/24"
  availability_zone       = data.aws_availability_zones.available.names[0]
  map_public_ip_on_launch = true

  tags = { Name = "${var.project_name}-public-subnet-1" }
}

resource "aws_subnet" "ecommerce_public_subnet_2" {
  vpc_id                  = aws_vpc.ecommerce_vpc.id
  cidr_block              = "10.0.2.0/24"
  availability_zone       = data.aws_availability_zones.available.names[1]
  map_public_ip_on_launch = true

  tags = { Name = "${var.project_name}-public-subnet-2" }
}

resource "aws_subnet" "ecommerce_private_subnet_1" {
  vpc_id            = aws_vpc.ecommerce_vpc.id
  cidr_block        = "10.0.3.0/24"
  availability_zone = data.aws_availability_zones.available.names[0]

  tags = { Name = "${var.project_name}-private-subnet-1" }
}

resource "aws_subnet" "ecommerce_private_subnet_2" {
  vpc_id            = aws_vpc.ecommerce_vpc.id
  cidr_block        = "10.0.4.0/24"
  availability_zone = data.aws_availability_zones.available.names[1]

  tags = { Name = "${var.project_name}-private-subnet-2" }
}

resource "aws_route_table" "ecommerce_public_rt" {
  vpc_id = aws_vpc.ecommerce_vpc.id

  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.ecommerce_igw.id
  }

  tags = { Name = "${var.project_name}-public-rt" }
}

resource "aws_route_table_association" "ecommerce_public_rt_assoc_1" {
  subnet_id      = aws_subnet.ecommerce_public_subnet_1.id
  route_table_id = aws_route_table.ecommerce_public_rt.id
}

resource "aws_route_table_association" "ecommerce_public_rt_assoc_2" {
  subnet_id      = aws_subnet.ecommerce_public_subnet_2.id
  route_table_id = aws_route_table.ecommerce_public_rt.id
}