'use strict';

const { aiReplyByPost } = require('../remote/aiReplayByPost');

/**
 * 帖子 AI 回复控制器。
 * IPC：controller.aiPostReplyCtr.generate
 */
class AiPostReplyCtrController {
  async generate(args = {}) {
    const contentText = String(args?.content?.text || '').trim();
    if (!contentText) {
      return { success: false, msg: '帖子内容为空' };
    }

    const params = {
      appId: String(args.appId || args.platform || 'x').trim().toLowerCase(),
      replyType: args.replyType === 'comment' ? 'comment' : 'content',
      myRole: args.myRole === 'op' ? 'op' : 'commenter',
      content: {
        text: contentText,
        author:
          args.content?.author && typeof args.content.author === 'object'
            ? args.content.author
            : {},
      },
      thread: Array.isArray(args.thread) ? args.thread : [],
      output: {
        n: Math.max(1, Math.min(10, Number(args.output?.n) || 1)),
        language: String(args.output?.language || 'en').trim().toLowerCase(),
        allowEmoji:'auto', // ['never', 'always'].includes(args.output?.allowEmoji)? args.output.allowEmoji: 'auto',
        withTranslation: args.output?.withTranslation !== false,
      },
    };

    if (args.targetCommentId) {
      params.targetCommentId = String(args.targetCommentId);
    }
    if (typeof args.output?.allowHashtag === 'boolean') {
      params.output.allowHashtag = args.output.allowHashtag;
    }
    if (typeof args.output?.explain === 'boolean') {
      params.output.explain = args.output.explain;
    }
    if (
      args.strategyOverride &&
      typeof args.strategyOverride === 'object'
    ) {
      params.strategyOverride = args.strategyOverride;
    }

    return aiReplyByPost(params, {
      link: String(args.link || args.pageUrl || '').trim(),
    });
  }
}

AiPostReplyCtrController.toString = () => '[class AiPostReplyCtrController]';
module.exports = AiPostReplyCtrController;
