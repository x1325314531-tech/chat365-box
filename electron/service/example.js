'use strict';

const { logger } = require('ee-core/log');

class ExampleService {

  async test(args) {
    const obj = {
      status: 'ok',
      params: args
    };
    logger.info('ExampleService obj:', obj);
    return obj;
  }
}

ExampleService.toString = () => '[class ExampleService]';
const exampleService = new ExampleService();
module.exports = {
  ExampleService,
  exampleService,
};
