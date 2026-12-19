# Static site for ritmo.phsdev.com: /privacidade, /termos, /excluir-conta, /password-reset and assetlinks.
# Nginx 1.30.9-alpine pinned by digest on 2026-12-19 after a Trivy scan (docs/analises/2026-12-18-auditoria-seguranca.md).
# The paused web hosting fixture (Q80) keeps its own older pin (docs/analises/2026-10-23-preparo-https-iphone.md).
FROM nginx:1.30.9-alpine@sha256:83cc137be6094da4a311e2882a048eb15d463ff06250f4c05dd611d27468bdce
COPY deploy/nginx.conf /etc/nginx/nginx.conf
COPY deploy/security-headers.conf /etc/nginx/ritmo-security-headers.conf
COPY --chown=0:0 privacidade/index.html /usr/share/nginx/site/privacidade/index.html
COPY --chown=0:0 termos/index.html /usr/share/nginx/site/termos/index.html
COPY --chown=0:0 excluir-conta/index.html /usr/share/nginx/site/excluir-conta/index.html
COPY --chown=0:0 password-reset/index.html /usr/share/nginx/site/password-reset/index.html
COPY --chown=0:0 .well-known/assetlinks.json /usr/share/nginx/site/.well-known/assetlinks.json
COPY --chown=0:0 assets/ /usr/share/nginx/site/assets/
USER 101:101
EXPOSE 8080
# Run nginx directly: the image entrypoint scripts would try to write under /etc/nginx.
ENTRYPOINT ["nginx","-g","daemon off;"]
