set -e
mkdir -p "$DATA_DIR/tls" "$DATA_DIR/uploads"
if [ ! -f "$DATA_DIR/tls/cert.pem" ]; then
  openssl req -x509 -newkey rsa:2048 -nodes -days 3650 \
    -keyout "$DATA_DIR/tls/key.pem" -out "$DATA_DIR/tls/cert.pem" \
    -subj "/CN=Charla" \
    -addext "subjectAltName=${CERT_SAN:-IP:127.0.0.1,DNS:localhost}"
fi
exec node server.js
