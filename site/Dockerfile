# Static site for ritmo.phsdev.com: /privacidade, /termos, /excluir-conta, /password-reset and assetlinks.
# Same pinned Nginx 1.30.6-alpine image as the web hosting fixture (docs/analises/2026-10-23-preparo-https-iphone.md).
FROM nginx@sha256:47928bf67eb62a1863cb08d9ecb52d3e704304ba614eaee17884204677702951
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
