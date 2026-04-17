// --- 🎧 媒体拦截器 ---
 const MediaInterceptor = {
       
    init: () => {
        webFrame.executeJavaScript(`
            window.SCRM_BLOB_MAP = new Map();
            const originalCreateObjectURL = window.URL.createObjectURL;
            window.URL.createObjectURL = function (obj) {
                const url = originalCreateObjectURL(obj);
                if (obj instanceof Blob && (obj.type.includes('audio') || obj.type.includes('image'))) {
                    if (window.SCRM_BLOB_MAP.size >= 150) {
                        const oldestKey = window.SCRM_BLOB_MAP.keys().next().value;
                        window.SCRM_BLOB_MAP.delete(oldestKey);
                    }
                    window.SCRM_BLOB_MAP.set(url, obj);
                }
                return url; 
            };
            const originalRevokeObjectURL = window.URL.revokeObjectURL;
            window.URL.revokeObjectURL = function(url) {
                if (window.SCRM_BLOB_MAP.has(url)) window.SCRM_BLOB_MAP.delete(url);
                return originalRevokeObjectURL(url);
            };
            const originalPlay = window.HTMLAudioElement.prototype.play;
            window.HTMLAudioElement.prototype.play = function() {
                window.dispatchEvent(new CustomEvent('scrm-audio-play-triggered', { detail: { url: this.src } }));
                return originalPlay.apply(this, arguments);
            };
        `);
        console.log('🚫 [Sniffer] 媒体拦截:')
        window.addEventListener('scrm-audio-play-triggered', (e) => ActiveMatcher.onAudioPlayIntercepted(e.detail.url));
    },
     onAudioPlayIntercepted: async (blobUrl) => {
        if (!ActiveMatcher.currentTargetId) return;
        const matchedId = ActiveMatcher.currentTargetId;

        setTimeout(() => { ActiveMatcher.pauseCurrentAudio(matchedId); }, 10);

        const base64 = await webFrame.executeJavaScript(`
            new Promise((resolve) => {
                const blob = window.SCRM_BLOB_MAP.get('${blobUrl}');
                if (!blob) return resolve(null);
                const reader = new FileReader();
                reader.onloadend = () => resolve(reader.result);
                reader.onerror = () => resolve(null);
                reader.readAsDataURL(blob);
            });
        `);

        if (base64) {
            ActiveMatcher.sendToBackend(matchedId, base64);
        } else {
            const msgWrapper = document.querySelector(WA_DOM.bubble.messageNode.replace('{id}', matchedId));
            if (msgWrapper) Translator.renderVoiceTag(msgWrapper, '❌ 数据丢失');
        }
        ActiveMatcher.currentTargetId = null;
    },
    startIdentifyImage: async (messageId, msgNode) => {
        const btn = msgNode.querySelector('.scrm-identify-img-btn span');
        if (btn) btn.innerText = '⏳ 获取大图中...';
        try {
            const imgs = msgNode.querySelectorAll('img');
            let blobUrl = null, thumbBase64 = null, finalBase64 = null;
            imgs.forEach(img => {
                if (img.src.startsWith('blob:')) blobUrl = img.src;
                if (img.src.startsWith('data:image')) thumbBase64 = img.src;
            });
            if (blobUrl) {
                finalBase64 = await webFrame.executeJavaScript(`
                    new Promise((resolve) => {
                        const blob = window.SCRM_BLOB_MAP.get('${blobUrl}');
                        if (!blob) return resolve(null);
                        const url = URL.createObjectURL(blob);
                        const img = new Image();
                        img.crossOrigin = 'anonymous';
                        img.onload = () => {
                            try {
                                const canvas = document.createElement('canvas');
                                canvas.width = img.naturalWidth;
                                canvas.height = img.naturalHeight;
                                const ctx = canvas.getContext('2d');
                                ctx.drawImage(img, 0, 0);
                                const pngData = canvas.toDataURL('image/png', 1.0);
                                URL.revokeObjectURL(url);
                                resolve(pngData);
                            } catch (e) {
                                URL.revokeObjectURL(url);
                                resolve(null);
                            }
                        };
                        img.onerror = () => {
                            URL.revokeObjectURL(url);
                            resolve(null);
                        };
                        img.src = url;
                    });
                `);
            }
            if (!finalBase64) finalBase64 = thumbBase64;
            if (!finalBase64) { if (btn) btn.innerText = '❌ 未找可用图片'; return; }
            if (btn) btn.innerText = '🤖 AI 识别中...';
            const textResult = await ipcRenderer.invoke('controller/framework/identifyImage', { messageId, base64: finalBase64 });
            Translator.renderImageResult(messageId, textResult);
            if (btn) btn.innerText = '✅ 识别成功';
        } catch (error) {
            if (btn) btn.innerText = '❌ 识别失败';
        }
    },
};

 module.exports = {
  MediaInterceptor
};