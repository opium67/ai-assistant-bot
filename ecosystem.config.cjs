const path = require("path");

module.exports = {
  apps: [
    {
      name: "ai-assistant-bot",
      script: "src/index.ts",
      interpreter: "node",
      node_args: "--experimental-sqlite --import tsx",
      cwd: path.resolve(__dirname),
      autorestart: true,
      max_restarts: 15,
      restart_delay: 5000,
      watch: false,
      env: {
        NODE_ENV: "production",
      },
    },
  ],
};