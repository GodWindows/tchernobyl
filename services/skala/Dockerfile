FROM golang:1.26-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY *.go ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /skala .

FROM gcr.io/distroless/static:nonroot
COPY --from=build /skala /skala
EXPOSE 8084
ENTRYPOINT ["/skala"]
