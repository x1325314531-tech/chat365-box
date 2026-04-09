'use strict';

const { logger } = require('ee-core/log');
const { exampleService } = require('../service/example');

class ExampleController {

  async test(args, event) {
    const result = await exampleService.test('electron');
    logger.info('service result:', result);
    return 'hello electron-egg';
  }
}

ExampleController.toString = () => '[class ExampleController]';
module.exports = ExampleController;
