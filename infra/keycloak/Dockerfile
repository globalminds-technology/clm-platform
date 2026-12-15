# syntax=docker/dockerfile:1
# Production Keycloak for CLM company SSO. Build from the repository root:
#   docker build -f infra/keycloak/Dockerfile -t clm-keycloak .
#
# Optimized build (no start-dev): PostgreSQL, Organizations, health and
# metrics are baked in, so startup does not rebuild. TLS ends at the load
# balancer; Keycloak serves HTTP behind it and trusts X-Forwarded-* headers.
# Required settings are checked by start.sh before Keycloak starts.
ARG KEYCLOAK_VERSION=26.0.7

FROM quay.io/keycloak/keycloak:${KEYCLOAK_VERSION} AS build
ENV KC_DB=postgres \
    KC_FEATURES=organization \
    KC_HEALTH_ENABLED=true \
    KC_METRICS_ENABLED=true
RUN /opt/keycloak/bin/kc.sh build

FROM quay.io/keycloak/keycloak:${KEYCLOAK_VERSION}
COPY --from=build /opt/keycloak/ /opt/keycloak/
COPY --chown=keycloak:keycloak infra/docker/keycloak/realm-export.json /opt/keycloak/data/import/realm-export.json
COPY --chown=keycloak:keycloak --chmod=0755 infra/keycloak/start.sh /opt/keycloak/bin/clm-start.sh
ENV KC_DB_SCHEMA=keycloak \
    KC_HTTP_ENABLED=true \
    KC_HTTP_PORT=8080 \
    KC_PROXY_HEADERS=xforwarded \
    KC_HOSTNAME_STRICT=true \
    KC_LOG_LEVEL=INFO
USER keycloak
EXPOSE 8080 9000
ENTRYPOINT ["/opt/keycloak/bin/clm-start.sh"]
