// Configuration pm2 pour le bot Instagram.
// Lancer (sur le VPS) : pm2 start ecosystem.config.js
//   puis : pm2 save && pm2 startup   (pour le demarrage automatique au boot)
//
// Le bot tourne en mode boucle (--loop) pour un usage 24/7.
// DISPLAY=:1 permet d'afficher le navigateur dans le bureau VNC (mode headful).

module.exports = {
  apps: [
    {
      name: 'insta-bot',
      script: 'dist/index.js',
      args: '--loop',
      cwd: __dirname,
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '600M',
      // Decommente la ligne suivante pour afficher le navigateur dans le VNC display :1
      // env: { DISPLAY: ':1', NODE_ENV: 'production' },
      env: {
        NODE_ENV: 'production',
      },
      out_file: 'logs/pm2-out.log',
      error_file: 'logs/pm2-error.log',
      time: true,
    },
  ],
};
