// Process entry point (Passenger startup file). Builds the app, starts HTTP, attaches realtime.
const http = require('http');
const app = require('./app');

const PORT = process.env.PORT || 3000;
const server = http.createServer(app);

try {
  require('./modules/realtime/server').attach(server);
} catch (e) {
  app.locals.startupErrors.push(`Realtime init error: ${e.message}`);
}

try {
  require('./modules/jobs').start();
} catch (e) {
  app.locals.startupErrors.push(`Background jobs init error: ${e.message}`);
}

server.listen(PORT, () => {
  console.log(`Unicycle API server running on port ${PORT}`);
  const errors = app.locals.startupErrors;
  if (errors.length > 0) {
    console.error('STARTUP ERRORS DETECTED:', errors);
  } else {
    console.log('Startup successful with no immediate errors');
  }
});

module.exports = server;
