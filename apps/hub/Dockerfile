# CLM hub (Go). Build from the repository root:
#   docker build -f apps/hub/Dockerfile -t clm-hub .
FROM golang:1.22-alpine AS build
WORKDIR /src
COPY packages/gateway-protocol ./packages/gateway-protocol
COPY apps/hub/go.mod apps/hub/go.sum ./apps/hub/
WORKDIR /src/apps/hub
RUN go mod download
COPY apps/hub/cmd ./cmd
COPY apps/hub/internal ./internal
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/clm-hub ./cmd/hub

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /out/clm-hub /clm-hub
EXPOSE 8443
ENTRYPOINT ["/clm-hub"]
