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
    }  
};

 module.exports = {
  MediaInterceptor
};