{{flutter_js}}
{{flutter_build_config}}

// Production builds serve Google-hosted web resources (fallback fonts, the
// Firebase JS SDK) from this server: tool/self_host_web_resources.sh mirrors
// them and writes self_hosted.js. Without it, as under `flutter run`, Flutter
// and FlutterFire fall back to Google's CDNs.
(async () => {
  let config = {};
  try {
    const selfHosted = await import('./self_hosted.js');
    config = await selfHosted.prepare();
  } catch (_) {
    // Not a production build: keep the defaults.
  }
  _flutter.loader.load({
    config,
    serviceWorkerSettings: {
      serviceWorkerVersion: {{flutter_service_worker_version}},
    },
  });
})();
