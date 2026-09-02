server {
    listen 80;
    listen [::]:80;
    server_name convert.brobertiello.com;
    return 301 https://$host$request_uri;
}
server {
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name convert.brobertiello.com;
    ssl_certificate /etc/letsencrypt/live/convert.brobertiello.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/convert.brobertiello.com/privkey.pem;
    include /etc/letsencrypt/options-ssl-nginx.conf;
    ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem;

    # The container's nginx sets COOP/COEP/CSP; proxy_pass forwards them untouched.
    # Do not add_header here, or the isolation headers would be replaced.
    location / {
        proxy_pass http://127.0.0.1:3003;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
