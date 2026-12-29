if (process.env.EXPO_PUBLIC_RITMO_NOTIFICATION_SPIKE === '1') {
  require('./harness/notification-spike.ts');
} else if (process.env.EXPO_PUBLIC_RITMO_TECHNICAL_HARNESS === '1' || process.env.EXPO_PUBLIC_RITMO_HTTP_HARNESS === '1') {
  require('./harness/index.ts');
} else {
  require('./src/core/telemetry/start.ts').startErrorReports();
  require('expo-router/entry');
}
