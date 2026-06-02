/**
 * Logger centralise base sur winston.
 * Ecrit a la fois dans la console (lisible) et dans des fichiers (logs/).
 */
import { createLogger, format, transports } from 'winston';
import * as fs from 'fs';
import * as path from 'path';

const LOG_DIR = path.resolve(process.cwd(), 'logs');

// Cree le dossier logs/ s'il n'existe pas (sinon winston echoue au demarrage).
if (!fs.existsSync(LOG_DIR)) {
  fs.mkdirSync(LOG_DIR, { recursive: true });
}

const logLevel = process.env.LOG_LEVEL || 'info';

const consoleFormat = format.combine(
  format.colorize(),
  format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
  format.printf(({ level, message, timestamp }) => `${timestamp} [${level}] ${message}`)
);

const fileFormat = format.combine(
  format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
  format.json()
);

export const logger = createLogger({
  level: logLevel,
  transports: [
    new transports.Console({ format: consoleFormat }),
    new transports.File({
      filename: path.join(LOG_DIR, 'bot.log'),
      format: fileFormat,
      maxsize: 5 * 1024 * 1024, // 5 Mo par fichier
      maxFiles: 5,
    }),
    new transports.File({
      filename: path.join(LOG_DIR, 'error.log'),
      level: 'error',
      format: fileFormat,
      maxsize: 5 * 1024 * 1024,
      maxFiles: 5,
    }),
  ],
});

export default logger;
