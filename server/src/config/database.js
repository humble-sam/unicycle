const mysql = require('mysql2/promise');

// Don't call dotenv here - it's called in index.js before this module is imported
// Environment variables should already be available

// Create pool with explicit defaults for safety
const dbConfig = {
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || '',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || '',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  enableKeepAlive: true,
  keepAliveInitialDelay: 0
};

const pool = mysql.createPool(dbConfig);

// READ COMMITTED for every pooled connection. MariaDB 11.8 enables innodb_snapshot_isolation, so under the default
// REPEATABLE READ a locking read of a row changed after the transaction's snapshot fails with "Record has changed
// since last read" (e.g. concurrent signups both bumping community member counts). All read-modify-write paths
// in this app use explicit row locks (FOR UPDATE) or conditional UPDATEs, which is what READ COMMITTED needs.
pool.pool.on('connection', (conn) => {
  conn.query('SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED');
});

// Test connection (skipped under tests so unit tests never open sockets)
if (process.env.NODE_ENV !== 'test') pool.getConnection()
  .then(connection => {
    console.log('Database connected successfully');
    connection.release();
  })
  .catch(err => {
    console.error('Database connection failed:', err.message);
  });

module.exports = pool;
