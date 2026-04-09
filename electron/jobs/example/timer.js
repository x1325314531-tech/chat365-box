'use strict';

/**
 * V4 不再使用 ee-core/jobs/baseJobClass；示例子任务保留空实现以免误引用时报错。
 */
class TimerJob {
  constructor(params) {
    this.params = params;
  }

  async handle() {
    return;
  }
}

TimerJob.toString = () => '[class TimerJob]';
module.exports = TimerJob;
