output "bucket_name" {
  value = aws_s3_bucket.ecommerce_bucket.bucket
}

output "bucket_arn" {
  value = aws_s3_bucket.ecommerce_bucket.arn
}