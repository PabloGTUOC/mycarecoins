# Build the Flutter web app. Firebase web config is compiled in via
# lib/firebase_options.dart, so no build args are needed.
FROM ghcr.io/cirruslabs/flutter:3.44.0 AS build
WORKDIR /app
COPY pubspec.yaml pubspec.lock ./
# Path dependency_overrides must exist before pub get.
COPY third_party ./third_party
RUN flutter pub get
COPY . .
# Empty API_BASE = same-origin requests; nginx below proxies /api and
# /uploads to the backend container. --no-web-resources-cdn serves CanvasKit
# from this server instead of www.gstatic.com, so visitors' browsers never
# contact Google just to draw the page.
RUN flutter build web --release --csp --no-web-resources-cdn --dart-define=API_BASE=
# Fallback fonts and the Firebase JS SDK, mirrored into build/web for the same reason.
RUN tool/self_host_web_resources.sh

FROM nginx:1.27-alpine
COPY --from=build /app/build/web /usr/share/nginx/html
COPY security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
