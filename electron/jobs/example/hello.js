'use strict';

class HelloJob {
  async handle() {
    return;
  }
}

HelloJob.toString = () => '[class HelloJob]';
module.exports = HelloJob;
