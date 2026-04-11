'use strict';

const { app } = require('electron');

module.exports = {
  CoreApp: {
    appQuit() {
      app.quit();
    },
  },
};
