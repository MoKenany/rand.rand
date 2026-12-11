pipeline {
    agent any

    options {
        timestamps()
        disableConcurrentBuilds()
        buildDiscarder(logRotator(numToKeepStr: '10'))
        timeout(time: 40, unit: 'MINUTES')
    }

    triggers {
        pollSCM('H/2 * * * *')
    }

    environment {
        DH       = credentials('dockerhub-creds')
        SERVICES = 'product user order payment search web'
        OLD_REPO = 'yousefzz/nova-ecommerce'
        TAG      = "${env.BUILD_NUMBER}"
    }

    stages {

        stage('Checkout') {
            steps {
                checkout scm
                sh 'git log -1 --oneline'
            }
        }

        stage('Docker Login') {
            steps {
                sh 'echo "$DH_PSW" | docker login -u "$DH_USR" --password-stdin'
            }
        }

        stage('Build Images') {
            steps {
                sh '''
                    set -e
                    for s in $SERVICES; do
                        echo "=== Building $s ==="
                        docker build -t "$DH_USR/nova-ecommerce:$s-$TAG" "services/$s"
                    done
                '''
            }
        }

        stage('Push Images') {
            steps {
                sh '''
                    set -e
                    for s in $SERVICES; do
                        echo "=== Pushing $s ==="
                        docker push "$DH_USR/nova-ecommerce:$s-$TAG"
                    done
                '''
            }
        }

        stage('Deploy to Kubernetes') {
            steps {
                withCredentials([
                    file(credentialsId: 'kubeconfig', variable: 'KUBECONFIG'),
                    string(credentialsId: 'db-password', variable: 'DB_PASS'),
                    string(credentialsId: 'jwt-secret', variable: 'JWT')
                ]) {
                    sh '''
                        set -e
                        kubectl get nodes

                        # Never apply a secrets file from the repo
                        rm -f k8s/01-secrets.yaml

                        # Namespace first, then the Secret built from Jenkins credentials
                        kubectl apply -f k8s/00-namespace.yaml
                        kubectl -n ecommerce create secret generic ecommerce-secrets \
                            --from-literal=POSTGRES_USER=ecommerce \
                            --from-literal=POSTGRES_PASSWORD="$DB_PASS" \
                            --from-literal=POSTGRES_DB=ecommerce \
                            --from-literal=JWT_SECRET="$JWT" \
                            --dry-run=client -o yaml | kubectl apply -f -

                        # Point the manifests (in this workspace only) at the new images
                        for s in $SERVICES; do
                            sed -i "s#$OLD_REPO:$s-v1#$DH_USR/nova-ecommerce:$s-$TAG#" k8s/*.yaml
                        done
                        grep -rn "image:" k8s

                        chmod +x rollback.sh
                        # Applies k8s/, waits for each rollout, rolls back on failure
                        ./rollback.sh
                    '''
                }
            }
        }

        stage('Verify') {
            steps {
                withCredentials([file(credentialsId: 'kubeconfig', variable: 'KUBECONFIG')]) {
                    sh '''
                        kubectl get pods -n ecommerce -o wide
                        kubectl get svc -n ecommerce
                    '''
                }
            }
        }
    }

    post {
        always {
            sh 'docker logout || true'
            sh 'docker image prune -f || true'
        }
        success {
            echo "Deployed build ${env.BUILD_NUMBER} successfully."
        }
        failure {
            echo 'Pipeline failed. If the deploy step failed, rollback.sh already tried to undo it.'
        }
    }
}
