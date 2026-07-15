const mysql = require('mysql2/promise');

function createPool({ withDatabase = true } = {}) {
  return mysql.createPool({
    host: process.env.MYSQL_HOST || 'localhost',
    port: Number(process.env.MYSQL_PORT) || 3306,
    user: process.env.MYSQL_USER || 'root',
    password: process.env.MYSQL_PASSWORD || '',
    database: withDatabase ? process.env.MYSQL_DATABASE || 'projetmenu' : undefined,
    waitForConnections: true,
    connectionLimit: 10,
    namedPlaceholders: false,
    multipleStatements: true,
  });
}

const pool = createPool();

module.exports = { createPool, pool };
