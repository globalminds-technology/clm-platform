# CLM substation (Go). Build from the repository root:
#   docker build -f apps/gateway/Dockerfile -t clm-substation .
FROM golang:1.22-alpine AS build
WORKDIR /src
COPY packages/gateway-protocol ./packages/gateway-protocol
COPY apps/gateway/go.mod apps/gateway/go.sum* ./apps/gateway/
COPY apps/gateway/cmd ./apps/gateway/cmd
COPY apps/gateway/internal ./apps/gateway/internal
WORKDIR /src/apps/gateway
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/clm-substation ./cmd/substation

FROM alpine:3.20
RUN apk --no-cache add ca-certificates tzdata && adduser -D -u 10001 clm
COPY --from=build /out/clm-substation /usr/local/bin/clm-substation
ENV CLM_STATE_DIR=/var/lib/clm-substation
RUN mkdir -p /var/lib/clm-substation && chown clm /var/lib/clm-substation
USER clm
# No EXPOSE: the substation only makes outbound connections.
ENTRYPOINT ["/usr/local/bin/clm-substation"]
