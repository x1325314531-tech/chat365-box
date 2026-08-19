<template>
  <div class="im-main">
    <template v-if="activeSession">
      <div class="chat-header">
        <div class="header-user">
          <span class="title" v-if="isGroupChatActive"> {{activeSession.remark ? activeSession.remark:activeSession.user1Id }}</span>
          <span class="title" v-else>正在与 {{activeSession.remark ? activeSession.remark:activeSession.user1Id }} 对话</span>
          <!-- 插件 -->
          <span v-if="!isGroupChatActive && (visitorServiceStatus === 'disconnected' || !activeSession.online)" class="sub-title offline">已离线</span>
          <span v-else-if="!isGroupChatActive && activeSession.user2Id" class="sub-title">已接线</span>
          <span v-else-if="!isGroupChatActive" class="sub-title wait">等待接线...</span>
        </div>
        <div class="header-ops">
          <div v-if="!isGroupChatActive" class="header-file">

            <div class="file-label">是否允许插件端发图片</div>
            <div class="file-switch">
              <el-switch
                v-model="fileSwitch"
                :active-value="true"
                :inactive-value="false"
                class="ml-2"
                @change="handlenfileSwitch"
                style="--el-switch-on-color: #13ce66; --el-switch-off-color: #ff4949"
              />
            </div>
            <div class="file-refresh">
              <el-button :icon="Refresh" size="small"  class="custom-refresh-btn" circle @click="handlenfileSwitchRefresh(activeSession)"></el-button>
            </div>
          </div>
          <!-- <div class="tools-translate">
            <a href="javascript:;" class="translate-toggle" :class="translateSettingForm.translateToggle ? 'translate-close':'translate-open'" @click="handleTranslateToggle">
              <i class="iconfont " :class="translateSettingForm.translateToggle ? 'icon-close':'icon-open'"></i>
              <span>翻译</span>
            </a>
            <el-popover
              placement="bottom-end"
              width="340"
              trigger="click"
              popper-class="translate-popover"
            >
              <div class="popover-content">
                <el-form :model="translateSettingForm" label-position="left" label-width="80px" size="large"> 
                  <el-form-item label="对方语言">
                    <el-select v-model="translateSettingForm.targetLanguage" filterable style="width: 100%" @change="saveTranslateConfig">
                      <el-option v-for="item in languageOptions" :key="item.code" :label="item.displayName || item.name" :value="item.code" />
                    </el-select>
                  </el-form-item>
                  <el-form-item label="我方语言">
                    <el-select v-model="translateSettingForm.sourceLanguage" filterable style="width: 100%" @change="saveTranslateConfig">
                      <el-option v-for="item in languageOptions" :key="item.code" :label="item.displayName || item.name" :value="item.code" />
                    </el-select>
                  </el-form-item>
                  
                  <div class="divider"></div>
                  
                  <div class="setting-item">
                    <div class="item-info">
                      <div class="label">发送翻译</div>
                      <div class="sub-label">将发送的消息翻译成对方语言</div>
                    </div>
                    <el-switch v-model="translateSettingForm.sendTranslate" @change="saveTranslateConfig" />
                  </div>
                  
                  <div class="preview-checkbox">
                    <el-checkbox v-model="translateSettingForm.translatePreview" @change="saveTranslateConfig">翻译预览</el-checkbox>
                  </div>

                  <div class="setting-item">
                    <div class="item-info">
                      <div class="label">接收翻译</div>
                      <div class="sub-label">将接收的消息翻译成我方语言</div>
                    </div>
                    <el-switch v-model="translateSettingForm.receiveTranslate" @change="saveTranslateConfig" />
                  </div>
                  
                  <div class="divider"></div>
                     <div class="setting-item">
                    <div class="item-info">
                      <div class="label">关闭发送含中文的消息</div>
                      <div class="sub-label">关闭后禁止发送中文消息，禁止发送</div>
                    </div>
                    <el-switch v-model="translateSettingForm.sendMessageWithChinese" @change="saveTranslateConfig" />
                  </div>
                </el-form>
              </div>
            <template #reference>
              <div class="translate-setting">
                <i class="iconfont icon-setting"></i>
              </div>
            </template>
            </el-popover>
          </div> -->
          <el-button v-if="!isGroupChatActive && !activeSession.user2Id" type="primary" size="small" round @click="handleAccept">接入会话
          </el-button>
          <el-button :icon="Refresh" size="small" circle @click="handleSelectSession(activeSession)"
          ></el-button>
       
        </div>
        
      </div>

      <div ref="messageList" class="message-container" @scroll="handleMessageListScroll">
        <div class="translate-type-tip" aria-label="translate languages">
          <span class="hint-label">接收语言</span>
          <span class="hint-left"> {{ receiveLanguageDisplay }}</span>
          <span class="hint-sep" aria-hidden="true">-</span>
          <span class="hint-label">发送语言</span>
          <span class="hint-right">{{ sendLanguageDisplay }}</span>
        </div>
        <div v-if="pagination.loading" class="history-loading-status">
          <i class="el-icon-loading"></i> 正在加载历史记录...
        </div>
        <div v-if="!pagination.hasMore && messages.length > 0" class="history-none-status">
          已显示全部历史记录 
        </div>
        <div
          v-for="msg in visibleMessages"
          :key="getMessageMeta(msg).key"
          class="message-wrapper"
          :class="getMessageMeta(msg).wrapperClass"
          :data-message-id="getMessageMeta(msg).messageId"
          :data-context-id="getMessageMeta(msg).contextId"
          :data-create-time="getMessageMeta(msg).createTime"
          @contextmenu.prevent="getMessageMeta(msg).canContextMenu && handleContextMenu($event, msg)"
        >
          <div v-if="msg.messageType == 21" class="msg-system-text">
            <span>{{ msg.content }}</span>
          </div>

          <div v-else-if="isGroupChatActive && msg.messageStatus == 2" class="msg-system-text">
            <span>{{ formatMsgTime(msg.createTime) }} ({{ getMessageMeta(msg).revokeName }} 已撤回)</span>
          </div>

          <template v-else>
            <div class="msg-avatar" :class="getMessageMeta(msg).avatarTheme" :title="getMessageMeta(msg).avatarTitle">{{ getMessageMeta(msg).avatarLabel }}</div>
            <div class="msg-content-box">
              <div class="msg-account-name" v-if="getMessageMeta(msg).showAccountName"> {{ getMessageMeta(msg).accountName }}</div>
              <div class="msg-bubble-wrapper-row">
                <div v-if="getMessageMeta(msg).isSelf && msg.sendFailed" class="msg-send-failed-container">
                  <div v-if="msg.showRetryPopover" class="retry-popover" @click="handleRetryMessage(msg)">
                    点击重试
                  </div>
                  <div class="fail-icon-circle" @click.stop="toggleRetryPopover(msg)">
                    <svg class="fail-svg" viewBox="0 0 16 16" width="16" height="16">
                      <circle cx="8" cy="8" r="8" fill="#ff4d4f" />
                      <rect x="7.2" y="3.5" width="1.6" height="5.5" rx="0.8" fill="#ffffff" />
                      <circle cx="8" cy="11.5" r="0.9" fill="#ffffff" />
                    </svg>
                  </div>
                </div>
                <div v-else-if="getMessageMeta(msg).isSelf && msg.sendPending" class="msg-send-pending-container" title="发送中">
                  <span class="send-loading-spinner" aria-hidden="true"></span>
                </div>
                <!-- 群聊“对方已读”回执气泡左侧展示已读人姓名与数量圆圈，点击展开谁已读 -->
                <el-popover
                  v-if="getMessageMeta(msg).showReadReceipt"
                  placement="left"
                  trigger="click"
                  :width="280"
                  popper-class="msg-read-receipt-popover"
                >
                  <template #reference>
                    <div class="msg-read-receipt" :title="`${getMessageMeta(msg).readCount}人已读`">
                      <span class="read-count-circle" aria-hidden="true">{{ getMessageMeta(msg).readCount }}</span>
                    </div>
                  </template>
                  <div class="read-receipt-panel">
                    <div class="read-receipt-tabs">
                      <div
                        class="receipt-tab-item"
                        :class="{ 'is-active': getReceiptTab(getMessageMeta(msg).key) === 'read' }"
                        @click="setReceiptTab(getMessageMeta(msg).key, 'read')"
                      >
                        <span class="tab-count">{{ getMessageMeta(msg).readCount }}</span>
                        <span class="tab-label">已读</span>
                      </div>
                      <div
                        class="receipt-tab-item"
                        :class="{ 'is-active': getReceiptTab(getMessageMeta(msg).key) === 'unread' }"
                        @click="setReceiptTab(getMessageMeta(msg).key, 'unread')"
                      >
                        <span class="tab-count">{{ getMessageMeta(msg).unreadCount }}</span>
                        <span class="tab-label">未读</span>
                      </div>
                    </div>
                    <div class="read-receipt-list">
                      <template v-if="getReceiptTab(getMessageMeta(msg).key) === 'read'">
                        <div
                          v-for="reader in getMessageMeta(msg).readAccounts"
                          :key="reader.accountId"
                          class="read-receipt-item"
                        >
                          <span class="reader-avatar is-customer">{{ getReaderAvatarLabel(reader) }}</span>
                          <span class="reader-name" :title="getReaderDisplayName(reader)">{{ getReaderDisplayName(reader) }}</span>
                        </div>
                        <div v-if="!getMessageMeta(msg).readAccounts.length" class="empty-receipt-hint">暂无已读人员</div>
                      </template>
                      <template v-else>
                        <div
                          v-for="reader in getMessageMeta(msg).unreadAccounts"
                          :key="reader.accountId"
                          class="read-receipt-item"
                        >
                          <span class="reader-avatar is-customer">{{ getReaderAvatarLabel(reader) }}</span>
                          <span class="reader-name" :title="getReaderDisplayName(reader)">{{ getReaderDisplayName(reader) }}</span>
                        </div>
                        <div v-if="!getMessageMeta(msg).unreadAccounts.length" class="empty-receipt-hint">所有人已读</div>
                      </template>
                    </div>
                  </div>
                </el-popover>
                <div class="msg-bubble" :class="{ 'wechat-audio-bubble-wrapper': msg.messageType == '2' }">
                <div v-if="msg.messageType == 0 || !msg.messageType" class="text-content" :class="{'is-revoked': msg.messageStatus == 2}">
                  <template v-if="msg.translatedContent">
                    <div class="origin-text"> {{ getMessageMeta(msg).originText }}</div>
                                          <div class="translated-text">
                      <template v-if="getMessageMeta(msg).isSelf">
                        <div class="translate-line">
                          <svg class="translate-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22C17.5228 22 22 17.5228 22 12C22 6.47715 17.5228 2 12 2C6.47715 2 2 6.47715 2 12C2 17.5228 6.47715 22 12 22Z"/><path d="M9 15L11 9L13 15"/><path d="M9.5 13H12.5"/></svg>
                          <span class="translate-value">{{ msg.content }}</span>
                        </div>
                      </template>
                      <template v-else>
                        <div class="translate-line">
                          <svg class="translate-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8l6 6M4 14l6-6 2-3M2 5h12M7 2h1M22 22l-5-10-5 10M14 18h6"/></svg>
                          <span class="translate-value">{{ msg.translatedContent }}</span>
                        </div>
                      </template>
                    </div>
                  </template>
                  <template v-else>
                    {{ msg.content }}
                  </template>
                </div>

                <div v-else-if="msg.messageType == '1'" class="image-message-content">
                  <el-image
                    :src="msg.content"
                    :preview-src-list="getMessageMeta(msg).previewSrcList"
                    class="img-content"
                    fit="cover"
                  >
                    <template #placeholder>
                      <div class="image-slot is-loading">
                        <Loading class="image-loading-icon" />
                      </div>
                    </template>
                    <template #error>
                      <div class="image-slot"><i class="el-icon-picture"></i></div>
                    </template>
                  </el-image>
                  <div class="image-translate-panel">
                    <button
                      type="button"
                      class="image-translate-btn"
                      :class="{ 'is-loading': getImageTranslationState(msg).status === 'loading' }"
                      :disabled="getImageTranslationState(msg).status === 'loading'"
                      title="图片翻译"
                      @click.stop="handleTranslateImageMessage(msg)"
                    >
                      <svg class="image-translate-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M5 8l6 6M4 14l6-6 2-3M2 5h12M7 2h1M22 22l-5-10-5 10M14 18h6"/>
                      </svg>
                      <span>{{ getImageTranslationState(msg).status === 'loading' ? '翻译中...' : '图片翻译' }}</span>
                    </button>
                    <div v-if="getImageTranslationState(msg).status === 'success'" class="image-translate-result">
                      {{ getImageTranslationState(msg).text }}
                    </div>
                    <div v-else-if="getImageTranslationState(msg).status === 'error'" class="image-translate-error">
                      {{ getImageTranslationState(msg).msg || '图片翻译失败' }}
                    </div>
                  </div>
                </div>

                <div
                  v-else-if="msg.messageType == '6'"
                  class="file-content"
                  role="button"
                  tabindex="0"
                  @click.stop="downloadChatFile(msg)"
                  @keydown.enter.prevent.stop="downloadChatFile(msg)"
                  @keydown.space.prevent.stop="downloadChatFile(msg)"
                >
                  <div class="file-info">
                    <span class="file-type-icon" aria-hidden="true">
                      <el-icon><Paperclip /></el-icon>
                    </span>
                    <span class="file-name" :title="getMessageMeta(msg).fileFullName">
                      <span class="file-name-main">{{ getMessageMeta(msg).fileName }}</span>
                      <span class="file-name-ext">{{ getMessageMeta(msg).fileExtName }}</span>
                    </span>
                  </div>
                  <el-button
                    link
                    class="file-download-btn"
                    title="下载文件"
                    aria-label="下载文件"
                    @click.stop="downloadChatFile(msg)"
                  >
                    <el-icon><Download /></el-icon>
                  </el-button>
                </div>

                <div v-else-if="msg.messageType == '2'" class="audio-content">
                  <button
                    type="button"
                    class="wechat-audio-bubble"
                    :class="{ 'is-playing': isChatAudioPlaying(msg) }"
                    @click.stop="toggleChatAudioMessage(msg)"
                  >
                    <span class="wechat-voice-icon" aria-hidden="true">
                      <i></i>
                      <i></i>
                      <i></i>
                    </span>
                    <span class="audio-duration-text">{{ getChatAudioDurationText(msg) }}</span>
                  </button>
                  <audio
                    v-if="!hasChatAudioDuration(msg)"
                    :src="msg.content"
                    preload="metadata"
                    class="audio-duration-probe"
                    @loadedmetadata="handleChatAudioMetadataLoaded(msg, $event)"
                    @click.stop
                  ></audio>
                </div>

                <div v-else-if="msg.messageType == '4'" class="video-content">
                  <video :src="msg.content" controls style="max-width: 300px; border-radius: 4px;"/>
                </div>
              </div>
              </div>
              <div class="msg-meta">
                {{ formatMsgTime(msg.createTime) }}
                <span v-if="msg.messageStatus == 2" class="revoke-text">({{ getMessageMeta(msg).revokeName }} 已撤回)</span>
                <span
                  v-else-if="getMessageMeta(msg).showAllReadStatus"
                  class="msg-status is-read group-all-read-status"
                  title="所有人已读"
                >
                  <svg class="status-icon" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
                    <path d="M6.5 11.2 2.8 7.5l.9-.9 2.8 2.8 7.6-7.6.9.9z" fill="currentColor"></path>
                  </svg>
                </span>
                <span
                  v-else-if="getMessageMeta(msg).showStatus"
                  class="msg-status"
                  :class="getMessageMeta(msg).statusClass"
                >
                  {{ getMessageMeta(msg).statusText }}
                  <svg class="status-icon" viewBox="0 0 1024 1024" width="12" height="12">
                    <path d="M512 0C229.23 0 0 229.23 0 512s229.23 512 512 512 512-229.23 512-512S794.77 0 512 0z m0 960C264.95 960 64 759.05 64 512S264.95 64 512 64s448 200.95 448 448-200.95 448-448 448z" fill="currentColor"></path>
                    <path d="M725.33 346.67L448 624 298.67 474.67 253.33 520l194.67 194.67 322.67-322.67z" fill="currentColor"></path>
                  </svg>
                </span>
              </div>
            </div>
          </template>
        </div>
        <div v-if="typingPreview.visible" class="message-wrapper is-other typing-preview">
          <div class="msg-avatar">U</div>
          <div class="msg-content-box">
            <div class="msg-bubble">
              <div class="text-content">
                <div class="origin-text">{{ typingPreview.content }}</div>
                <div v-if="typingPreview.translatedContent" class="translated-text">
                  <div class="translate-line">
                    <svg class="translate-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8l6 6M4 14l6-6 2-3M2 5h12M7 2h1M22 22l-5-10-5 10M14 18h6"/></svg>
                    <span class="translate-value">{{ typingPreview.translatedContent }}</span>
                  </div>
                </div>
              </div>
            </div>
            <div class="typing-status">
              <span>正在输入 </span>
              <span class="typing-dots"><i></i><i></i><i></i></span>
              <span v-if="typingPreview.translating"> 翻译中...</span>
            </div>
          </div>
        </div>
      </div>

      <div class="chat-footer">
        <div class="footer-preview">
          <TranslateNormalPreviewPanel
            :visible="normalPreviewVisible"
            v-model:text="normalPreviewText"
            theme-color="#409eff"
            @send="sendFromNormalPreviewPanel"
            @close="closeNormalPreviewPanel"
          />
          <TranslateAiPolishPanel
            :visible="aiPolishVisible"
            v-model:options="aiPolishOptions"
            v-model:selected-index="aiPolishSelectedIndex"
            :show-zh="aiPolishShowZh"
            :zh-lines="aiPolishZhLines"
            theme-color="#409eff"
            @send="sendFromAiPolishPanel"
            @close="closeAiPolishPanel"
            @retry-zh="retryAiPolishZhLine"
            @update:show-zh="handleAiPolishShowZhChange"
          />
        </div>
        <div class="footer-fy-type">
          <FyTypeSelector
            v-model="translateSettingForm.fyType"
            theme-color="#409eff"
            @change="handleFyTypeChange"
            @gear-click="handleFyTypeGearClick"
          />
        </div>
        <div class="footer-body">
        <div class="footer-tools">
          <el-upload :action="uploadUrl" :headers="headers" :show-file-list="false"
                     :before-upload="() => handleUploadStart('1')"
                     :on-success="res=>handleUploadSuccess(res,'1')"
                     :on-error="() => handleUploadError('1')"
                     :disabled="uploadingImage"
                     name="file"
                     accept="image/png, image/jpeg, image/gif, image/jpg"
          >
            <el-icon :class="{ 'is-loading': uploadingImage }" :title="uploadingImage ? '图片上传中...' : '图片'" :size="20">
              <component :is="uploadingImage ? Loading : Picture" />
            </el-icon>
          </el-upload>
          <el-popover
            v-model:visible="emojiPickerVisible"
            placement="top-start"
            trigger="click"
            popper-class="emoji-popover"
          >
            <Picker
              v-if="emojiPickerVisible"
              :data="emojiIndex"
              set="apple"
              :native="true"
              :show-preview="false"
              :show-skin-tones="false"
              :emoji-size="20"
              :per-line="8"
              :picker-styles="{ height: '300px' }"
              title=""
              @select="sendEmojiSticker"
            />
            <template #reference>
              <button type="button" title="表情包" class="tool-icon emoji-tool">
                <svg class="emoji-svg-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                  <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.8" />
                  <circle cx="9" cy="10" r="1.15" fill="currentColor" />
                  <circle cx="15" cy="10" r="1.15" fill="currentColor" />
                  <path d="M8.2 14.1c.9 1.45 2.15 2.15 3.8 2.15s2.9-.7 3.8-2.15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
                </svg>
              </button>
            </template>
          </el-popover>
          <el-icon
            :title="isRecordingVoice ? `停止录音 ${recordingDurationText}` : '录制语音'"
            :size="20"
            class="tool-icon voice-tool"
            :class="{ 'is-recording': isRecordingVoice, 'is-loading': uploadingVoice }"
            @click="toggleVoiceRecording"
          >
            <component :is="uploadingVoice ? Loading : Microphone" />
          </el-icon>
          <el-upload :action="uploadUrl" :headers="headers" :show-file-list="false"
                     :before-upload="handleVideoUploadStart"
                     :on-success="handleVideoUploadSuccess"
                     :on-error="handleVideoUploadError"
                     :disabled="uploadingVideo"
                     name="file"
                     accept="video/*"
          >
            <el-icon
              :title="uploadingVideo ? '视频上传中...' : '视频'"
              :size="20"
              class="tool-icon"
              :class="{ 'is-loading': uploadingVideo }"
            >
              <component :is="uploadingVideo ? Loading : VideoCamera" />
            </el-icon>
          </el-upload>
          <el-upload :action="uploadUrl" :headers="headers" :show-file-list="false"
                     :before-upload="handleFileUploadStart"
                     :on-success="handleFileUploadSuccess"
                     :on-error="handleFileUploadError"
                     :disabled="uploadingFile"
                     name="file"
          >
           <el-icon
             :title="uploadingFile ? '文件上传中...' : '文件'"
             :size="20"
             class="folder-icon"
             :class="{ 'is-loading': uploadingFile }"
           >
          <component :is="uploadingFile ? Loading : FolderAdd" />
          </el-icon>
          </el-upload>
        </div>
        <div class="footer-input">
          <div v-if="!isGroupChatActive && !activeSession.user2Id" class="input-lock-mask">
            <el-button type="success" round size="large" @click="handleAccept">立即接线以发送消息</el-button>
          </div>
          <textarea v-model="messageText" placeholder="请输入消息内容..." @input="handleMessageInputChange" @keydown.enter.prevent="sendTextMessage"
          ></textarea>
       
          <div v-if="translatingInput" class="translating-tip">
            <el-icon class="translating-tip-icon is-loading" :size="20">
              <Loading />
            </el-icon>
            <span>{{translateSettingForm.fyType===6 ? '润色中':'翻译中'}}...</span>
          </div>
        </div>
        <div class="footer-bottom" :class="{ 'is-group-chat': isGroupChatActive }">
          <span v-if="!isGroupChatActive" class="status-indicator" :class="serviceConnectionStatus" :title="serviceConnectionTooltip">{{
              serviceConnectionText
            }}</span>
          <el-button type="primary" size="large" :disabled="sendButtonDisabled" :title="sendButtonTitle" @click="sendTextMessage">发送
            (Enter)
          </el-button>
        </div>
        </div>
      </div>
    </template>

    <div v-else class="chat-empty">
      <div class="empty-holder">
        <i class="el-icon-chat-line-round"></i>
        <p>请选择左侧会话接入服务</p>
      </div>
    </div>
  </div>
  <ul v-show="contextMenuVisible" :style="{ left: contextMenuPosition.left + 'px', top: contextMenuPosition.top + 'px' }" class="custom-context-menu">
    <li @click="handleRevoke">撤回</li>
  </ul>

  <el-dialog
    title="翻译设置"
    v-model="translateDialogVisible"
    width="400px"
    append-to-body
  >
    <el-form :model="translateSettingForm" label-width="100px" size="small">
      <el-form-item label="对方语言">
        <el-select v-model="translateSettingForm.targetLanguage" filterable style="width: 100%" @change="saveTranslateConfig">
          <el-option v-for="item in languageOptions" :key="item.code" :label="item.displayName || item.name" :value="item.code" />
        </el-select>
      </el-form-item>
      <el-form-item label="我方语言">
        <el-select v-model="translateSettingForm.sourceLanguage" filterable style="width: 100%" @change="saveTranslateConfig">
          <el-option v-for="item in languageOptions" :key="item.code" :label="item.displayName || item.name" :value="item.code" />
        </el-select>
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="translateDialogVisible = false">取消</el-button>
      <el-button type="primary" @click="handleConfirmTranslateSetting">确定</el-button>
    </template>
  </el-dialog>


  <el-dialog title="修改备注" v-model="remarkDialogVisible" width="420px" append-to-body>
    <el-form :model="remarkForm" label-width="70px">
      <el-form-item label="备注">
        <el-input
          v-model="remarkForm.remark"
          maxlength="50"
          show-word-limit
          clearable
          placeholder="请输入备注"
        />
      </el-form-item>
    </el-form>
    <template #footer>
      <div class="dialog-footer">
        <el-button @click="remarkDialogVisible = false">取 消</el-button>
        <el-button type="primary" :loading="remarkSaving" @click="submitRemark">确 定</el-button>
      </div>
    </template>
  </el-dialog>
</template>

<script setup>
import { computed, inject, toRefs, ref, onMounted, onBeforeUnmount, watch, h } from 'vue';
import { ElMessage, ElNotification } from 'element-plus';
import { Refresh, Loading, Picture, FolderAdd, Microphone, VideoCamera, Paperclip, Download } from '@element-plus/icons-vue';
import { Picker, EmojiIndex } from 'emoji-mart-vue-fast/src';
import data from 'emoji-mart-vue-fast/data/all.json';
import 'emoji-mart-vue-fast/css/emoji-mart.css';
import FyTypeSelector from './FyTypeSelector.vue';
import TranslateNormalPreviewPanel from './TranslateNormalPreviewPanel.vue';
import TranslateAiPolishPanel from './TranslateAiPolishPanel.vue';
import { ipc } from '@/utils/ipcRenderer';

const ctx = inject('imContext');
// Extract states as refs so they can be mutated/read in template just like local refs
const { 
  activeSession, fileSwitch, translateSettingForm, translateConfigNew, languageOptions,
  messages, pagination, userInfo, typingPreview, previewTranslatedText,
  isEditingPreview, uploadingImage, messageText, translatingInput,
  isGroupChatActive,
  normalPreviewVisible, normalPreviewText, aiPolishVisible, aiPolishOptions,
  aiPolishSelectedIndex, aiPolishShowZh, aiPolishZhLines,
  senderNameMap,
  wsStatus, visitorServiceStatus, contextMenuVisible, contextMenuPosition, translateDialogVisible,
  remarkDialogVisible, remarkForm, remarkSaving, uploadUrl, headers
} = toRefs(ctx.state);
const isSystemReconnecting = computed(() => wsStatus.value !== 'connected');
const serviceConnectionStatus = computed(() => {
  if (isSystemReconnecting.value) return 'reconnecting';
  if (visitorServiceStatus.value === 'disconnected' || activeSession.value?.online === false) return 'visitor-offline';
  return 'visitor-online';
});
const serviceConnectionText = computed(() => {
  if (serviceConnectionStatus.value === 'reconnecting') return '系统重连中';
  if (serviceConnectionStatus.value === 'visitor-offline') return '访客已离线';
  return '访客在线';
});
const serviceConnectionTooltip = computed(() => {
  if (serviceConnectionStatus.value === 'reconnecting') return '当前网络连接异常，正在自动重连';
  if (serviceConnectionStatus.value === 'visitor-offline') return '插件端已断开连接，等待重新上线后可继续发送';
  return '访客当前在线';
});
const sendButtonDisabled = computed(() => translatingInput.value || !messageText.value.trim() || isSystemReconnecting.value);
const sendButtonTitle = computed(() => (
  isSystemReconnecting.value ? '当前网络连接异常，正在自动重连' : ''
));

// Extract methods directly
const {
  handlenfileSwitch, handlenfileSwitchRefresh, handleTranslateToggle,
  saveTranslateConfig, handleAccept, handleSelectSession, handleScroll,
  handleContextMenu, isSelf, getMsgAvatarTheme, getMsgAvatarTitle,
  getMsgAvatarLabel, formatMsgTime, isAllGroupMembersRead, handlePreviewDblClick, sendFromPreview,
  handleUploadStart, handleUploadSuccess, handleUploadError,
  handleMessageInputChange, sendTextMessage, handleRevoke,
  handleConfirmTranslateSetting, submitRemark,
  handleFyTypeChange, handleFyTypeGearClick,
  sendFromNormalPreviewPanel, sendFromAiPolishPanel,
  closeNormalPreviewPanel, closeAiPolishPanel,
  retryAiPolishZhLine, handleAiPolishShowZhChange,
  sendMsg, handleRetryMessage, handleTranslateImageMessage, getImageTranslationState
} = ctx.methods;

const messageList = ref(null);
const previewInput = ref(null);
const emojiPickerVisible = ref(false);
const isRecordingVoice = ref(false);
const uploadingVoice = ref(false);
const uploadingVideo = ref(false);
const uploadingFile = ref(false);
const pendingUploadFileName = ref('');
const recordingSeconds = ref(0);
const playingAudioKey = ref('');
const audioDurationMap = ref({});
const voiceChunks = [];
let voiceRecorder = null;
let voiceStream = null;
let recordingTimer = null;
let chatAudioPlayer = null;
const emojiIndex = new EmojiIndex(data);
const MESSAGE_RENDER_LIMIT = 240;
const renderAllLoadedMessages = ref(false);

const visibleMessages = computed(() => {
  const list = Array.isArray(messages.value) ? messages.value : [];
  if (renderAllLoadedMessages.value || list.length <= MESSAGE_RENDER_LIMIT) return list;
  return list.slice(-MESSAGE_RENDER_LIMIT);
});

const handleMessageListScroll = (event) => {
  if (!renderAllLoadedMessages.value && (event?.target?.scrollTop || 0) <= 80) {
    renderAllLoadedMessages.value = true;
  }
  handleScroll(event);
};

watch(
  () => activeSession.value?.id,
  () => {
    renderAllLoadedMessages.value = false;
  }
);

const recordingDurationText = computed(() => {
  const minutes = Math.floor(recordingSeconds.value / 60);
  const seconds = recordingSeconds.value % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
});
// 规划化已读列表
const normalizeReadList = (readList) => {
  if (Array.isArray(readList)) {
    return readList
      .map((item) => {
        // 兼容对象条目（{accountId, accountName} 等），否则按字符串/数字处理
        if (item && typeof item === 'object') {
          return String(item.accountId ?? item.id ?? item.userId ?? item.readAccountId ?? '').trim();
        }
        return String(item).trim();
      })
      .filter(Boolean);
  }
  if (typeof readList === 'string') {
    return readList.split(',').map((item) => item.trim()).filter(Boolean);
  }
  return [];
};
// 判断是否有已读
const hasPeerReadId = (readList) => {
  const currentAccountId = String(userInfo.value?.accountId || '').trim();
  return readList.some((id) => id && id !== currentAccountId);
};

const getChatFileName = (msg) => {
  const content = String(msg?.content || '').trim();
  const rawName = String(msg?.fileName || msg?.name || '').trim();
  if (rawName) return rawName;
  if (!content) return 'download';
  try {
    const pathname = new URL(content, window.location.href).pathname;
    const baseName = pathname.split('/').filter(Boolean).pop();
    return baseName ? decodeURIComponent(baseName) : 'download';
  } catch (_) {
    const baseName = content.split('?')[0].split('#')[0].split('/').filter(Boolean).pop();
    try {
      return baseName ? decodeURIComponent(baseName) : 'download';
    } catch (_) {
      return baseName || 'download';
    }
  }
};
const getmaskedName=(name) => {
  // 截取14个字符，中间6个字符用*代替
  const fileName = String(name || '');
  const extMatch = fileName.match(/(\.[^./\\]+)$/);
  const ext = extMatch ? extMatch[1] : '';
  const baseName = ext ? fileName.slice(0, -ext.length) : fileName;
  if (baseName.length <= 14) return `${baseName}${ext}`;
  return `${baseName.slice(0, 8)}******${baseName.slice(-6)}${ext}`;
}

const getMaskedFileNameParts = (name) => {
  const fileName = String(name || '');
  const extMatch = fileName.match(/(\.[^./\\]+)$/);
  const ext = extMatch ? extMatch[1] : '';
  const baseName = ext ? fileName.slice(0, -ext.length) : fileName;
  const displayBaseName = baseName.length <= 10 ? baseName : `${baseName.slice(0, 18)}...`;
  return { displayBaseName, ext, fullName: fileName };
};
const downloadChatFileByLink = (msg, url) => {
  const link = document.createElement('a');
  link.href = url;
  link.download = getmaskedName(getChatFileName(msg));
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};

const openDownloadedFileFolder = async (filePath) => {
  if (!filePath || !ipc?.invoke) return;
  try {
    await ipc.invoke('open-downloaded-file-folder', { filePath });
  } catch (error) {
    console.warn('[ChatWindow] open downloaded file folder failed:', error);
  }
};

const showDownloadCompleteNotification = (filePath) => {
  let notification = null;
  notification = ElNotification({
    title: '文件下载完成',
    type: 'success',
    duration: 6000,
    message: h('div', { class: 'download-complete-notification' }, [
      h('div', { class: 'download-complete-desc' }, '已保存到“下载”文件夹'),
      filePath
        ? h(
          'button',
          {
            type: 'button',
            class: 'download-complete-open-btn',
            onClick: () => {
              openDownloadedFileFolder(filePath);
              notification?.close?.();
            },
          },
          '打开文件夹'
        )
        : null,
    ]),
  });
};

const downloadChatFile = async (msg) => {
  const url = String(msg?.content || msg?.url || '').trim();
  if (!url) {
    ElMessage.warning('文件地址为空');
    return;
  }
  const fileName = getChatFileName(msg);
  if (ipc?.invoke && /^https?:\/\//i.test(url)) {
    try {
      const res = await ipc.invoke('download-chat-file', { url, fileName });
      if (res?.success) {
        showDownloadCompleteNotification(res?.filePath);
        return;
      }
      console.warn('[ChatWindow] download-chat-file failed:', res?.error || res);
    } catch (error) {
      console.warn('[ChatWindow] download-chat-file error:', error);
    }
  }
  downloadChatFileByLink(msg, url);
  ElMessage.success('已开始下载');
};

const handleVideoUploadStart = () => {
  uploadingVideo.value = true;
  return handleUploadStart('4');
};

const handleVideoUploadSuccess = (res) => {
  uploadingVideo.value = false;
  handleUploadSuccess(res, '4');
};

const handleVideoUploadError = () => {
  uploadingVideo.value = false;
  handleUploadError('4');
};

const handleFileUploadStart = (file) => {
  uploadingFile.value = true;
  pendingUploadFileName.value = file?.name || '';
  return handleUploadStart('6');
};

const handleFileUploadSuccess = (res) => {
  uploadingFile.value = false;
  handleUploadSuccess(res, '6', { fileName: pendingUploadFileName.value });
  pendingUploadFileName.value = '';
};

const handleFileUploadError = () => {
  uploadingFile.value = false;
  pendingUploadFileName.value = '';
  handleUploadError('6');
};

// 获取最后一条已读消息
const messageReadListMap = computed(() => {
  const list = Array.isArray(messages.value) ? messages.value : [];
  const readMap = new Map();
  let latestPeerReadList = [];

  for (let index = list.length - 1; index >= 0; index -= 1) {
    const msg = list[index];
    const readList = normalizeReadList(msg?.readList);
    if (readList.length) {
      readMap.set(msg, readList);
      if (hasPeerReadId(readList)) latestPeerReadList = readList;
      continue;
    }
    readMap.set(
      msg,
      msg?.readList === null && index !== list.length - 1 && latestPeerReadList.length
        ? latestPeerReadList
        : []
    );
  }
  return readMap;
});

// 获取消息已读列表
const getMessageReadList = (msg) => {
  return messageReadListMap.value.get(msg) || [];
};
// 判断消息是否已读
const isMessageRead = (msg) => {
  const readList = getMessageReadList(msg);
  if (!readList.length) return false;
  return hasPeerReadId(readList);
};
// 获取消息状态文本
const getMessageStatusText = (msg) => {
  if (msg.sendFailed) return '';
  if (msg.sendPending) return '';
  if (isSelf(msg) && isMessageRead(msg)) return '已读';
  if (isSelf(msg)) return '发送';
  return '';
};

const toggleRetryPopover = (msg) => {
  (messages.value || []).forEach((m) => {
    if (m !== msg) {
      m.showRetryPopover = false;
    }
  });
  msg.showRetryPopover = !msg.showRetryPopover;
};

const shouldShowMessageStatus = (msg) => Boolean(getMessageStatusText(msg));

// ========== 群聊“对方已读”回执（企业微信风格） ==========
/** 规范化单个已读人条目为 { accountId, accountName }，兼容对象/纯 id 两种形态 */
const normalizeReaderEntry = (item) => {
  if (item && typeof item === 'object') {
    const id = String(
      item.accountId ?? item.id ?? item.userId ?? item.readAccountId ?? ''
    ).trim();
    const name = String(
      item.accountName ?? item.name ?? item.nickname ?? item.userName ?? item.readAccountName ?? ''
    ).trim();
    return { accountId: id, accountName: name };
  }
  return { accountId: String(item ?? '').trim(), accountName: '' };
};

const buildReadNameMap = (readList) => {
  const nameMap = new Map();
  if (!Array.isArray(readList)) return nameMap;
  readList.forEach((item) => {
    if (!item || typeof item !== 'object') return;
    const entry = normalizeReaderEntry(item);
    if (entry.accountId && entry.accountName) {
      nameMap.set(entry.accountId, entry.accountName);
    }
  });
  return nameMap;
};

const getSessionRecvId = () => {
  const session = activeSession.value;
  if (!session) return '';
  return String(session.recvId ?? session.user1Id ?? '').trim();
};

/** 群聊已读列表需排除：当前客服账号；单聊模式排除对方虚拟 recvId/user1Id */
const shouldExcludeReadAccount = (reader) => {
  const accountId = String(reader?.accountId ?? '').trim();
  if (!accountId) return true;
  const currentAccountId = String(userInfo.value?.accountId || userInfo.value?.id || '').trim();
  if (accountId === currentAccountId) return true;
  if (isGroupChatActive.value) {
    return false;
  }
  const recvId = getSessionRecvId();
  return Boolean(recvId && accountId === recvId);
};

// 获取消息的已读人明细：优先 READ_MSG 累计的 readAccounts，兜底从 readList/readUserIds 推导 id 并补齐 readAccountName
const getMessageReadAccounts = (msg) => {
  const rawList = msg?.readList || msg?.readUserIds || msg?.reads || [];
  const nameMap = buildReadNameMap(rawList);
  let accounts = [];
  if (Array.isArray(msg?.readAccounts) && msg.readAccounts.length) {
    accounts = msg.readAccounts.map(normalizeReaderEntry).filter((r) => r.accountId);
  } else {
    const listFromMap = getMessageReadList(msg);
    const combinedIds = [...new Set([...normalizeReadList(rawList), ...listFromMap])];
    accounts = combinedIds.map((id) => ({ accountId: String(id), accountName: nameMap.get(String(id)) || '' }));
  }
  return accounts
    .map((reader) => ({
      ...reader,
      accountName: reader.accountName || nameMap.get(reader.accountId) || senderNameMap.value?.[reader.accountId] || '',
    }))
    .filter((reader) => !shouldExcludeReadAccount(reader));
};
const activeReceiptTabMap = ref({});
const getReceiptTab = (msgKey) => activeReceiptTabMap.value[msgKey] || 'read';
const setReceiptTab = (msgKey, tab) => {
  activeReceiptTabMap.value = { ...activeReceiptTabMap.value, [msgKey]: tab };
};

// 获取群聊消息未读人明细（预期应读全员排除已读人）
const getMessageUnreadAccounts = (msg, readAccounts = []) => {
  if (!isGroupChatActive.value) return [];
  const currentIds = new Set([
    String(userInfo.value?.accountId || ''),
    String(userInfo.value?.id || ''),
  ].filter(Boolean));
  const rawService = activeSession.value?.multipartServiceId;
  let allIds = [];
  if (Array.isArray(rawService)) {
    allIds = rawService.map((id) => String(id).trim()).filter(Boolean);
  } else if (rawService != null && rawService !== '') {
    allIds = String(rawService).split(/[,，\s]+/).map((id) => id.trim()).filter(Boolean);
  }
  const readIdSet = new Set((readAccounts || []).map((r) => String(r?.accountId ?? '')).filter(Boolean));
  const unreadIds = allIds.filter((id) => !currentIds.has(id) && !readIdSet.has(id) && !shouldExcludeReadAccount({ accountId: id }));
  return unreadIds.map((id) => ({
    accountId: id,
    accountName: senderNameMap.value?.[id] || '',
  }));
};

const getReaderDisplayName = (reader) => {
  const name = String(
    reader?.accountName || senderNameMap.value?.[reader?.accountId] || ''
  ).trim();
  if (name) return name;
  const accountId = String(reader?.accountId ?? '').trim();
  return accountId ? `用户${accountId}` : '';
};

// 已读人头像：与群聊消息头像一致（绿色圆形 + 首字母）
const getReaderAvatarLabel = (reader) => {
  const name = getReaderDisplayName(reader);
  if (!name || name.startsWith('用户')) {
    const accountId = String(reader?.accountId || '').trim();
    return accountId ? accountId.slice(0, 1).toUpperCase() : 'U';
  }
  return name.length <= 2 ? name : name.substring(0, 1).toUpperCase();
};

// 气泡左侧已读摘要（当前仅用于 meta，界面已隐藏姓名摘要）
const getReadNamesText = (accounts, count) => {
  const names = (accounts || []).map((r) => getReaderDisplayName(r)).filter((name) => name && !name.startsWith('用户'));
  if (!names.length) return `${count}人已读`;
  const shown = names.slice(0, 2).join('、');
  if (count > 2) return `${shown} 等${count}人 已读`;
  return `${shown} 已读`;
};
const getChatAudioKey = (msg) =>
  String(msg?.id || msg?.messageId || msg?.contextId || msg?.tempId || `${msg?.createTime || ''}:${msg?.content || ''}`);

const formatAudioDuration = (value) => {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'string' && /^\d{1,2}:\d{2}$/.test(value.trim())) return value.trim();
  const numberValue = Number(value);
  if (!Number.isFinite(numberValue) || numberValue <= 0) return '';
  const totalSeconds = Math.max(1, Math.round(numberValue > 1000 ? numberValue / 1000 : numberValue));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes == 0) {
    return `${seconds}"`
  }
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
};

const getRawAudioDuration = (msg) =>
  msg?.duration ??
  msg?.audioDuration ??
  msg?.voiceDuration ??
  msg?.mediaDuration ??
  msg?.fileDuration ??
  msg?.seconds ??
  msg?.audioSeconds ??
  '';

const getChatAudioDurationText = (msg) => {
  const rawText = formatAudioDuration(getRawAudioDuration(msg));
  if (rawText) return rawText;
  return audioDurationMap.value[getChatAudioKey(msg)] || '--:--';
};

const hasChatAudioDuration = (msg) => getChatAudioDurationText(msg) !== '--:--';

const setChatAudioDuration = (msg, duration) => {
  const text = formatAudioDuration(duration);
  if (!text) return;
  const key = getChatAudioKey(msg);
  if (audioDurationMap.value[key] === text) return;
  audioDurationMap.value[key] = text;
};

const handleChatAudioMetadataLoaded = (msg, event) => {
  setChatAudioDuration(msg, event?.target?.duration);
};

const stopChatAudioMessage = () => {
  if (chatAudioPlayer) {
    chatAudioPlayer.pause();
    chatAudioPlayer.removeAttribute('src');
    chatAudioPlayer.load();
    chatAudioPlayer = null;
  }
  playingAudioKey.value = '';
};

const isChatAudioPlaying = (msg) => playingAudioKey.value === getChatAudioKey(msg);

const toggleChatAudioMessage = async (msg) => {
  const url = String(msg?.content || '').trim();
  if (!url) return;
  const key = getChatAudioKey(msg);
  if (playingAudioKey.value === key && chatAudioPlayer) {
    stopChatAudioMessage();
    return;
  }

  stopChatAudioMessage();
  const audio = new Audio(url);
  chatAudioPlayer = audio;
  playingAudioKey.value = key;

  audio.addEventListener('loadedmetadata', () => setChatAudioDuration(msg, audio.duration), { once: true });
  audio.addEventListener('ended', stopChatAudioMessage, { once: true });
  audio.addEventListener('error', stopChatAudioMessage, { once: true });

  try {
    await audio.play();
  } catch (error) {
    console.error('[ChatWindow] play audio failed:', error);
    stopChatAudioMessage();
  }
};

const stopVoiceStream = () => {
  if (recordingTimer) {
    clearInterval(recordingTimer);
    recordingTimer = null;
  }
  if (voiceStream) {
    voiceStream.getTracks().forEach((track) => track.stop());
    voiceStream = null;
  }
};

const uploadRecordedVoice = async (blob) => {
  const formData = new FormData();
  const file = new File([blob], `voice-${Date.now()}.webm`, { type: blob.type || 'audio/webm' });
  formData.append('file', file);
  uploadingVoice.value = true;
  try {
    const res = await fetch(uploadUrl.value, {
      method: 'POST',
      headers: headers.value,
      body: formData,
    });
    const data = await res.json();
    handleUploadSuccess(data, '2');
  } catch (error) {
    console.error('[ChatWindow] upload voice failed:', error);
    ElMessage.error('语音上传失败');
  } finally {
    uploadingVoice.value = false;
  }
};

const startVoiceRecording = async () => {
  if (!activeSession.value?.user2Id) {
    ElMessage.warning('请先接入会话');
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    ElMessage.warning('当前环境不支持录音');
    return;
  }
  try {
    voiceStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    voiceChunks.length = 0;
    voiceRecorder = new MediaRecorder(voiceStream);
    voiceRecorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) voiceChunks.push(event.data);
    };
    voiceRecorder.onstop = () => {
      const blob = new Blob(voiceChunks, { type: voiceRecorder?.mimeType || 'audio/webm' });
      stopVoiceStream();
      voiceRecorder = null;
      isRecordingVoice.value = false;
      if (blob.size <= 0) {
        ElMessage.warning('未录到语音');
        return;
      }
      void uploadRecordedVoice(blob);
    };
    voiceRecorder.start();
    isRecordingVoice.value = true;
    recordingSeconds.value = 0;
    recordingTimer = setInterval(() => {
      recordingSeconds.value += 1;
    }, 1000);
  } catch (error) {
    console.error('[ChatWindow] start voice recording failed:', error);
    stopVoiceStream();
    isRecordingVoice.value = false;
    ElMessage.warning('无法访问麦克风');
  }
};

const stopVoiceRecording = () => {
  if (voiceRecorder && voiceRecorder.state !== 'inactive') {
    voiceRecorder.stop();
  } else {
    stopVoiceStream();
    isRecordingVoice.value = false;
  }
};

const toggleVoiceRecording = () => {
  if (uploadingVoice.value) return;
  if (isRecordingVoice.value) {
    stopVoiceRecording();
  } else {
    void startVoiceRecording();
  }
};

const sendEmojiSticker = (emoji) => {
  if (!activeSession.value?.user2Id) {
    ElMessage.warning('请先接入会话');
    return;
  }
  const content = String(emoji?.native || emoji?.colons || emoji || '').trim();
  messageText.value += content;
  // if (!content) return;
  // sendMsg(content, '0');
  emojiPickerVisible.value = false;
};

const normalizeLangCode = (code, fallback = '') => {
  if (code === undefined || code === null || String(code).trim() === '') return fallback;
  const raw = String(code).trim();
  const lower = raw.toLowerCase();
  const map = { 'zh-cn': 'zh', 'zh-hans': 'zh', 'zh-tw': 'zh-tw', 'zh-hk': 'zh-tw', 'en-us': 'en', 'en-gb': 'en' };
  return map[lower] || lower || fallback;
};

const languageDisplayName = (code, fallback = '自动') => {
  const normalized = normalizeLangCode(code, '');
  if (!normalized || normalized === 'auto') return fallback;
  const matched = (languageOptions.value || []).find((item) => {
    const itemCode = normalizeLangCode(item?.code || item?.value || item?.key, '');
    return itemCode === normalized;
  });
  return matched?.displayName || matched?.name || matched?.label || String(code || '').toUpperCase();
};

const receiveLanguageDisplay = computed(() =>
  languageDisplayName(translateConfigNew.value?.receiveSettings?.rec_LanguageTarget || 'zh')
);

const sendLanguageDisplay = computed(() =>
  languageDisplayName(translateConfigNew.value?.sendSettings?.send_languageTarget || 'en')
);

const isMultipartServiceMessage = (msg) => {
  const senderId = String(msg?.sendId || '').trim();
  const multipartServiceId = activeSession.value?.multipartServiceId;
  if (!senderId || multipartServiceId === null || multipartServiceId === undefined) return false;
  if (Array.isArray(multipartServiceId)) {
    return multipartServiceId.some((id) => String(id || '').trim() === senderId);
  }
  const raw = String(multipartServiceId).trim();
  if (!raw) return false;
  return raw.split(/[,，\s]+/).some((id) => id.trim() === senderId) || raw.includes(senderId);
};

const messageMetaMap = computed(() => {
  const map = new Map();
  visibleMessages.value.forEach((msg) => {
    const selfMessage = isSelf(msg);
    const messageRead = isMessageRead(msg);
    // 群聊“对方已读”回执：仅自己发送的群消息、无失败/发送中、存在已读人时展示
    const readAccounts = selfMessage && isGroupChatActive.value && !msg?.sendFailed && !msg?.sendPending
      ? getMessageReadAccounts(msg)
      : [];
    const unreadAccounts = selfMessage && isGroupChatActive.value && !msg?.sendFailed && !msg?.sendPending
      ? getMessageUnreadAccounts(msg, readAccounts)
      : [];
    const showReadReceipt = readAccounts.length > 0;
    const showAllReadStatus = showReadReceipt && isAllGroupMembersRead(readAccounts);
    const statusText = msg?.sendFailed || msg?.sendPending || showReadReceipt
      ? ''
      : (selfMessage ? (messageRead ? '已读' : '发送') : '');
    const avatarTitle = getMsgAvatarTitle(msg);
    const multipartServiceMessage = isMultipartServiceMessage(msg);
    const content = String(msg?.content || '');
    const fileNameParts = getMaskedFileNameParts(getChatFileName(msg));
    map.set(msg, {
      key: msg?.id || msg?.tempId || msg?.contextId || `${msg?.createTime || ''}:${content}`,
      isSelf: selfMessage,
      wrapperClass: [
        selfMessage ? 'is-self' : 'is-other',
        { 'is-system': msg?.messageType == 21 || msg?.messageStatus == 2 }
      ],
      messageId: msg?.id || msg?.messageId || '',
      contextId: msg?.contextId || '',
      createTime: msg?.createTime || '',
      canContextMenu: selfMessage && msg?.messageStatus != 2,
      avatarTheme: getMsgAvatarTheme(msg),
      avatarTitle,
      avatarLabel: getMsgAvatarLabel(msg),
      showAccountName: msg?.messageStatus == 1 && multipartServiceMessage,
      accountName: selfMessage ? '' : avatarTitle,
      originText: selfMessage ? msg?.translatedContent : content,
      previewSrcList: content ? [content] : [],
      fileName: fileNameParts.displayBaseName,
      fileExtName: fileNameParts.ext,
      fileFullName: fileNameParts.fullName,
      revokeName: selfMessage
        ? (userInfo.value?.name || userInfo.value?.nickname || '我')
        : (senderNameMap.value?.[String(msg?.sendId || '')] || msg?.sendName || msg?.accountName || (!isGroupChatActive.value ? activeSession.value?.remark : '') || (avatarTitle !== 'U' && avatarTitle !== 'ME' ? avatarTitle : '') || '对方'),
      showStatus: Boolean(statusText),
      statusText,
      statusClass: messageRead ? 'is-read' : 'is-unread',
      showReadReceipt,
      showAllReadStatus,
      readAccounts,
      readCount: readAccounts.length,
      unreadAccounts,
      unreadCount: unreadAccounts.length,
      readNamesText: showReadReceipt ? getReadNamesText(readAccounts, readAccounts.length) : ''
    });
  });
  return map;
});

const getMessageMeta = (msg) => messageMetaMap.value.get(msg) || {
  key: msg?.id || msg?.tempId || msg?.contextId || `${msg?.createTime || ''}:${msg?.content || ''}`,
  isSelf: isSelf(msg),
  wrapperClass: [isSelf(msg) ? 'is-self' : 'is-other'],
  messageId: msg?.id || msg?.messageId || '',
  contextId: msg?.contextId || '',
  createTime: msg?.createTime || '',
  canContextMenu: false,
  avatarTheme: getMsgAvatarTheme(msg),
  avatarTitle: getMsgAvatarTitle(msg),
  avatarLabel: getMsgAvatarLabel(msg),
  showAccountName: false,
  accountName: '',
  originText: msg?.content || '',
  previewSrcList: msg?.content ? [msg.content] : [],
  fileName: getMaskedFileNameParts(getChatFileName(msg)).displayBaseName,
  fileExtName: getMaskedFileNameParts(getChatFileName(msg)).ext,
  fileFullName: getChatFileName(msg),
  revokeName: '',
  showStatus: false,
  statusText: '',
  statusClass: 'is-unread',
  showReadReceipt: false,
  showAllReadStatus: false,
  readAccounts: [],
  readCount: 0,
  readNamesText: ''
};

onMounted(() => {
  if (ctx.domRefs) {
    ctx.domRefs.messageList = messageList;
    ctx.domRefs.previewInput = previewInput;
  }
});

onBeforeUnmount(() => {
  stopChatAudioMessage();
  stopVoiceRecording();
});
</script>

<style scoped>
/* 主聊天区 */
.im-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  background: #f5f7fa;
  overflow: hidden;
}

.im-main .chat-header {
  height: 60px;
  padding: 0 20px;
  background: #fff;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  border-bottom: 1px solid #ebeef5;
}

.im-main .chat-header .header-user { 
  display: flex;
  align-items: flex-start;
  flex-direction: column;
  flex: 1 1 auto;
  min-width: 0;
}

.im-main .chat-header .header-user .title {
  font-weight: 600;
  font-size: 15px;
  color: #303133;
  display: block;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  line-height: 22px;
}

.im-main .chat-header .header-user .sub-title {
  font-size: 12px;
  color: #67c23a;
}

.im-main .chat-header .header-user .sub-title.wait {
  color: #e6a23c;
}

.im-main .chat-header .header-user .sub-title.offline {
  color: #f56c6c;
}

.im-main .chat-header .header-ops {
  display: flex;
  align-items: center;
  flex: 0 0 auto;
  gap: 8px;
  min-width: 0;
}

.im-main .chat-header .header-file {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  flex: 0 0 auto;
  border-radius: 8px;
  overflow: hidden;
  height: 32px;
  border: 1px solid rgba(70, 99, 237, 0.1);
  padding: 0 10px;
}
 .im-main .chat-header .header-file .file-label {
   font-size: 12px;
   color: #999;
   margin-right: 10px;
   max-width: 132px;
   overflow: hidden;
   text-overflow: ellipsis;
   white-space: nowrap;
 }
.im-main .chat-header .header-file .file-switch {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
}
.im-main .chat-header .header-file .file-refresh {
  flex: 0 0 auto;
  margin-left: 10px;
}

.im-main .chat-header .tools-translate {
  display: flex;
  align-items: center;
  border-radius: 8px;
  overflow: hidden;
  height: 32px;
  border: 1px solid rgba(70, 99, 237, 0.1);
}

.im-main .chat-header .tools-translate .translate-toggle {
  display: flex;
  align-items: center;
  gap: 6px;
  background-color: #e8ecfc;
  color: #4663ed;
  padding: 0 12px;
  height: 100%;
  text-decoration: none;
  transition: background-color 0.2s;
}

.im-main .chat-header .tools-translate .translate-toggle:hover {
  background-color: #dbe3ff;
}

.im-main .chat-header .tools-translate .translate-toggle .iconfont {
  font-size: 16px;
}

.im-main .chat-header .tools-translate .translate-toggle span {
  font-size: 13px;
  font-weight: 500;
}

.im-main .chat-header .tools-translate .translate-open {
  color: #515a6e;
  font-weight: 400;
  background-color: #f2f3f5;
}

.im-main .chat-header .tools-translate .translate-setting {
  display: flex;
  align-items: center;
  justify-content: center;
  color: #666;
  width: 38px;
  height: 100%;
  cursor: pointer;
  position: relative;
  border-left: 1px solid rgba(0, 0, 0, 0.05);
  transition: background-color 0.2s;
}

.im-main .chat-header .tools-translate .translate-setting:hover {
  background-color: #ededed;
}

.im-main .chat-header .tools-translate .translate-setting .iconfont {
  font-size: 16px;
}

.im-main .chat-header .tools-translate .translate-setting::after {
  content: '';
  position: absolute;
  top: 5px;
  right: 5px;
  width: 7px;
  height: 7px;
  background-color: #ff4d4f;
  border-radius: 50%;
  border: 1.5px solid #f5f5f5;
}

/* 消息容器 */
.im-main .message-container {
  flex: 1;
  min-width: 0;
  padding: 20px;
  overflow-y: auto;
}

.im-main .message-container .translate-type-tip {
  position: sticky;
  top: 0;
  z-index: 5;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: fit-content;
  min-width: 160px;
  max-width: 100%;
  margin: 0 auto 16px;
  padding: 6px 14px;
  border: 1px solid rgba(0, 0, 0, 0.08);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.94);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.1);
  backdrop-filter: blur(12px);
  color: #65676b;
  font-size: 12px;
  line-height: 1.2;
  white-space: nowrap;
  user-select: none;
}

.im-main .message-container .translate-type-tip .hint-left,
.im-main .message-container .translate-type-tip .hint-right {
  color: #65676b;
  text-decoration: underline;
}

.im-main .message-container .translate-type-tip .hint-label {
  color: #8a8f98;
  font-size: 11px;
}

.im-main .message-container .translate-type-tip .hint-sep {
  color: #a6abb3;
}

.im-main .message-container .history-loading-status,
.im-main .message-container .history-none-status {
  text-align: center;
  font-size: 12px;
  color: #909399;
  padding-bottom: 15px;
}

.im-main .message-container .message-wrapper {
  display: flex;
  min-width: 0;
  max-width: 100%;
  margin-bottom: 20px;
}

.im-main .message-container .message-wrapper.is-self {
  flex-direction: row-reverse;
}

.im-main .message-container .message-wrapper.is-self .msg-content-box {
  margin-right: 12px;
  align-items: flex-end;
}

.im-main .message-container .message-wrapper.is-self .msg-bubble {
  background: #409eff;
  color: #fff;
  border-radius: 12px 12px 2px 12px;
}

.im-main .message-container .message-wrapper.is-self .msg-avatar {
  background: #409eff;
}

.im-main .message-container .message-wrapper.is-other .msg-content-box {
  margin-left: 12px;
  align-items: flex-start;
}

.im-main .message-container .message-wrapper.is-other .msg-bubble {
  background: #fff;
  color: #303133;
  border-radius: 12px 12px 12px 2px;
}

.im-main .message-container .message-wrapper.is-other .msg-avatar {
  background: #909399;
}

.is-customer {
  background: #67c23a !important;
}

.im-main .message-container .message-wrapper.is-system .msg-system-text span {
  background: rgba(0, 0, 0, 0.1);
  color: #999;
  font-size: 13px;
  padding: 2px 12px;
  border-radius: 20px;
}

.im-main .message-container .message-wrapper .msg-avatar {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
}

.im-main .message-container .message-wrapper .msg-content-box {
  display: flex;
  flex-direction: column;
  max-width: 70%;
  min-width: 0;
}
.msg-account-name { 
  font-size: 12px;
  color: #c0c4cc;
}
.im-main .message-container .message-wrapper .msg-content-box .msg-bubble {
  max-width: 100%;
  padding: 10px 14px;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.02);
  box-sizing: border-box;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble.wechat-audio-bubble-wrapper {
  position: relative;
  width: 104px;
  height: 38px;
  min-width: 72px;
  padding: 0;
  border-radius: 4px;
  box-shadow: none;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble.wechat-audio-bubble-wrapper::after {
  content: '';
  position: absolute;
  top: 13px;
  width: 10px;
  height: 10px;
  border-radius: 1px;
  transform: rotate(45deg);
}

.im-main .message-container .message-wrapper.is-self .msg-content-box .msg-bubble.wechat-audio-bubble-wrapper {
  /* background: #95ec69; */
  background: #409eff;
  color: #1f1f1f;
  border-radius: 4px;
}

.im-main .message-container .message-wrapper.is-self .msg-content-box .msg-bubble.wechat-audio-bubble-wrapper::after {
  right: -5px;
  background: #409eff;
}

.im-main .message-container .message-wrapper.is-other .msg-content-box .msg-bubble.wechat-audio-bubble-wrapper {
  background: #ffffff;
  color: #1f1f1f;
  border-radius: 4px;
}

.im-main .message-container .message-wrapper.is-other .msg-content-box .msg-bubble.wechat-audio-bubble-wrapper::after {
  left: -5px;
  background: #ffffff;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .text-content {
  font-size: 14px;
  line-height: 1.6;
  word-break: break-all;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .text-content .translate-line {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .text-content .translate-icon {
  width: 14px;
  height: 14px;
  flex-shrink: 0;
  opacity: 0.85;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .text-content .translate-value {
  word-break: break-all;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .text-content.is-revoked {
  text-decoration: line-through;
  opacity: 0.8;
}

.revoke-text {
  color: #999;
  font-size: 12px;
  margin-left: 6px;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .text-content .origin-text {
  margin-bottom: 4px;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .text-content .translated-text {
  margin-top: 6px;
  padding-top: 6px;
  border-top: 1px dashed rgba(0, 0, 0, 0.05);
  font-size: 13px;
  opacity: 0.85;
}

.im-main .message-container .typing-preview .msg-bubble {
  border: 1px dashed #d9e7f7;
}

.im-main .message-container .typing-preview .typing-status {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 5px;
  font-size: 11px;
  color: #909399;
}

.im-main .message-container .typing-preview .typing-dots {
  display: inline-flex;
  gap: 3px;
}

.im-main .message-container .typing-preview .typing-dots i {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: currentColor;
  animation: typing-pulse 1s infinite ease-in-out;
}

.im-main .message-container .typing-preview .typing-dots i:nth-child(2) {
  animation-delay: 0.15s;
}

.im-main .message-container .typing-preview .typing-dots i:nth-child(3) {
  animation-delay: 0.3s;
}

@keyframes typing-pulse {
  0%, 80%, 100% { opacity: 0.3; transform: translateY(0); }
  40% { opacity: 1; transform: translateY(-2px); }
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .img-content {
  max-width: 240px;
  border-radius: 4px;
  display: block;
  overflow: hidden;
  background: #f3f5f7;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble:has(.image-message-content) {
  padding: 0;
  background: transparent;
  box-shadow: none;
  overflow: visible;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .image-message-content {
  max-width: 240px;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
}

.im-main .message-container .message-wrapper.is-self .msg-content-box .msg-bubble .image-message-content {
  align-items: flex-end;
}

.im-main .message-container .message-wrapper.is-self .msg-content-box .msg-bubble .image-message-content .img-content {
  border: 10px solid #409eff;
  border-radius: 8px;
  background: #409eff;
  box-sizing: content-box;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .image-message-content .image-translate-panel {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  max-width: 240px;
}

.im-main .message-container .message-wrapper.is-self .msg-content-box .msg-bubble .image-message-content .image-translate-panel {
  align-items: flex-end;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .image-translate-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  max-width: 100%;
  padding: 0 8px;
  border: 0;
  border-radius: 12px;
  background: rgba(64, 158, 255, 0.12);
  color: #1677ff;
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .image-translate-btn:hover {
  background: rgba(64, 158, 255, 0.2);
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .image-translate-btn:disabled {
  cursor: default;
  opacity: 0.75;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .image-translate-btn.is-loading .image-translate-icon {
  animation: image-loading-spin 0.9s linear infinite;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .image-translate-icon {
  width: 14px;
  height: 14px;
  flex-shrink: 0;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .image-translate-result,
.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .image-translate-error {
  width: 100%;
  box-sizing: border-box;
  padding: 7px 9px;
  border-radius: 6px;
  font-size: 12px;
  line-height: 1.45;
  word-break: break-word;
  white-space: pre-wrap;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .image-translate-result {
  background: #f5f8ff;
  color: #303133;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .image-translate-error {
  background: #fff1f0;
  color: #f56c6c;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .image-slot {
  width: 240px;
  height: 160px;
  max-width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 4px;
  background: linear-gradient(135deg, #f6f8fa 0%, #eef1f5 100%);
  color: #a8abb2;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .image-slot.is-loading {
  position: relative;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .image-slot.is-loading::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.65), transparent);
  transform: translateX(-100%);
  animation: image-loading-sweep 1.2s ease-in-out infinite;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .image-loading-icon {
  width: 22px;
  height: 22px;
  z-index: 1;
  animation: image-loading-spin 0.9s linear infinite;
}

@keyframes image-loading-spin {
  to { transform: rotate(360deg); }
}

@keyframes image-loading-sweep {
  to { transform: translateX(100%); }
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .file-content {
  display: flex;
  align-items: center;
  width: 260px;
  max-width: 100%;
  height: 34px;
  box-sizing: border-box;
  padding: 0 4px 0 0;
  cursor: pointer;
  user-select: none;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .file-content .file-info {
  display: flex;
  align-items: center;
  flex: 1;
  min-width: 0;
  height: 100%;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .file-content .file-type-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 26px;
  width: 26px;
  height: 26px;
  margin-right: 9px;
  border-radius: 6px;
  background: #5a8cff;
  color: #fff;
  font-size: 16px;
  box-shadow: inset 0 -1px 0 rgba(0, 0, 0, 0.08);
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .file-content .file-info .file-name {
  display: inline-flex;
  align-items: center;
  flex: 1;
  min-width: 0;
  max-width: 100%;
  color: #111827;
  font-size: 14px;
  line-height: 20px;
  white-space: nowrap;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .file-content .file-info .file-name-main {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .file-content .file-info .file-name-ext {
  flex: 0 0 auto;
  margin-left: 2px;
  white-space: nowrap;
}

.im-main .message-container .message-wrapper.is-self .msg-content-box .msg-bubble .file-content .file-info .file-name {
  color: #fff;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .file-content .file-download-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 28px;
  width: 28px;
  height: 28px;
  margin-left: 8px;
  padding: 0;
  border: 0;
  color: #8a96a8;
  font-size: 21px;
}

.im-main .message-container .message-wrapper.is-self .msg-content-box .msg-bubble .file-content .file-download-btn {
  color: #fff;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .file-content:hover .file-download-btn,
.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .file-content:focus-visible .file-download-btn {
  color: #409eff;
}

.im-main .message-container .message-wrapper.is-self .msg-content-box .msg-bubble .file-content:hover .file-download-btn,
.im-main .message-container .message-wrapper.is-self .msg-content-box .msg-bubble .file-content:focus-visible .file-download-btn {
  color: #fff;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .video-content video {
  max-width: 300px;
  border-radius: 4px;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .audio-content {
  display: flex;
  align-items: center;
  width: 100%;
  height: 100%;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .wechat-audio-bubble {
  display: flex;
  align-items: center;
  width: 100%;
  height: 100%;
  padding: 0 14px;
  border: 0;
  background: transparent;
  color: inherit;
  cursor: pointer;
}

.im-main .message-container .message-wrapper.is-self .msg-content-box .msg-bubble .wechat-audio-bubble {
  justify-content: flex-end;
}

.im-main .message-container .message-wrapper.is-other .msg-content-box .msg-bubble .wechat-audio-bubble {
  justify-content: flex-start;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .wechat-voice-icon {
  position: relative;
  display: block;
  width: 22px;
  height: 22px;
}

.im-main .message-container .message-wrapper.is-self .msg-content-box .msg-bubble .wechat-voice-icon {
  transform: rotate(180deg);
}

.im-main .message-container .message-wrapper.is-other .msg-content-box .msg-bubble .wechat-voice-icon {
  transform: none;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .wechat-voice-icon::before {
  display: none;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .wechat-voice-icon i {
  position: absolute;
  top: 50%;
  display: block;
  transform: translateY(-50%);
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .wechat-voice-icon i:nth-child(1) {
  width: 4px;
  height: 4px;
  left: 4px;
  background: currentColor;
  border-radius: 50%;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .wechat-voice-icon i:nth-child(2) {
  width: 8px;
  height: 10px;
  left: 4px;
  border: 2px solid currentColor;
  border-left: 0;
  border-top-color: transparent;
  border-bottom-color: transparent;
  border-radius: 0 999px 999px 0;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .wechat-voice-icon i:nth-child(3) {
  width: 12px;
  height: 16px;
  left: 4px;
  border: 2px solid currentColor;
  border-left: 0;
  border-top-color: transparent;
  border-bottom-color: transparent;
  border-radius: 0 999px 999px 0;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .wechat-audio-bubble.is-playing .wechat-voice-icon i {
  animation: wechat-voice-blink 1.05s steps(1, end) infinite;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .wechat-audio-bubble.is-playing .wechat-voice-icon i:nth-child(2) {
  animation-delay: 0.18s;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .wechat-audio-bubble.is-playing .wechat-voice-icon i:nth-child(3) {
  animation-delay: 0.36s;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .audio-duration-text {
  position: absolute;
  top: 50%;
  color: #333333;
  font-size: 12px;
  line-height: 18px;
  white-space: nowrap;
  transform: translateY(-50%);
}

.im-main .message-container .message-wrapper.is-self .msg-content-box .msg-bubble .audio-duration-text {
  right: 35%;
  margin-right: 8px;
  color: #fff;
}

.im-main .message-container .message-wrapper.is-other .msg-content-box .msg-bubble .audio-duration-text {
  left: 35%;
  margin-left: 8px;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-bubble .audio-duration-probe {
  display: none;
}

@keyframes wechat-voice-blink {
  0%, 100% {
    opacity: 1;
  }
  33% {
    opacity: 0.25;
  }
  66% {
    opacity: 0.65;
  }
}

.im-main .message-container .message-wrapper .msg-content-box .msg-meta {
  font-size: 11px;
  color: #c0c4cc;
  margin-top: 4px;
  display: flex;
  align-items: center;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-meta .msg-status {
  margin-left: 6px;
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-meta .msg-status.is-read {
  color: #67c23a;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-meta .msg-status.is-unread {
  color: #c0c4cc;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-meta .msg-status .status-icon {
  margin-left: 2px;
}

.im-main .message-container .message-wrapper .msg-content-box .msg-meta .group-all-read-status {
  margin-left: 6px;
}

/* 底部输入区 */
.im-main .chat-footer {
  background: #fff;
  border-top: 1px solid #ebeef5;
}

.im-main .chat-footer .footer-preview {
  display: flex;
  align-items: center;
  padding: 0 16px;
}

.im-main .chat-footer .footer-fy-type {
  padding: 8px 16px 0;
}

.im-main .chat-footer .footer-preview .translate-preview-box {
  background: #f8f9fa;
  padding: 8px 12px;
  border-radius: 6px;
  font-size: 13px;
  border: 1px dashed #dcdfe6;
  z-index: 5;
  width: 100%;
  display: flex;
  align-items: center;
}

.im-main .chat-footer .footer-preview .translate-preview-box .preview-label {
  color: #909399;
  font-weight: 500;
}

.im-main .chat-footer .footer-preview .translate-preview-box .preview-text {
  color: #4663ed;
}

.im-main .chat-footer .footer-preview .translate-preview-box .preview-input {
  flex: 1;
}

.im-main .chat-footer .footer-body {
  padding: 12px 16px;
}

.im-main .chat-footer .footer-tools {
  display: flex;
  align-items: center;
  gap: 18px;
  margin-bottom: 8px;
}

.im-main .chat-footer .footer-tools .tool-icon,
.im-main .chat-footer .footer-tools :deep(.el-upload) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  color: #606266;
  cursor: pointer;
}

.im-main .chat-footer .footer-tools i {
  font-size: 20px;
  color: #606266;
  cursor: pointer;
  transition: transform 0.2s;
}

.im-main .chat-footer .footer-tools i:hover {
  color: #409eff;
  transform: scale(1.1);
}

.im-main .chat-footer .footer-tools .emoji-tool {
  padding: 0;
  border: 0;
  background: transparent;
}

.im-main .chat-footer .footer-tools .emoji-svg-icon {
  width: 20px;
  height: 20px;
  transition: color 0.2s, transform 0.2s;
}

.im-main .chat-footer .footer-tools .emoji-tool:hover .emoji-svg-icon {
  color: #409eff;
  transform: scale(1.1);
}

.im-main .chat-footer .footer-tools .voice-tool.is-recording {
  color: #f56c6c;
  animation: record-pulse 1s ease-in-out infinite;
}

.im-main .chat-footer .footer-tools .voice-tool.is-loading {
  color: #409eff;
  animation: image-loading-spin 0.9s linear infinite;
}

.im-main .chat-footer .footer-tools .tool-icon.is-loading,
.im-main .chat-footer .footer-tools .folder-icon.is-loading {
  color: #409eff;
  animation: image-loading-spin 0.9s linear infinite;
}

:global(.emoji-popover) {
  width: auto !important;
  padding: 0 !important;
  border: none !important;
  border-radius: 8px !important;
  overflow: hidden;
}

:global(.emoji-popover .emoji-mart) {
  border: 0;
}

:global(.emoji-popover .emoji-mart-scroll) {
  height: 238px;
}

:global(.download-complete-notification) {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

:global(.download-complete-desc) {
  color: #606266;
  font-size: 13px;
  line-height: 18px;
}

:global(.download-complete-open-btn) {
  align-self: flex-start;
  padding: 0;
  border: 0;
  background: transparent;
  color: #409eff;
  font-size: 13px;
  line-height: 18px;
  cursor: pointer;
}

:global(.download-complete-open-btn:hover) {
  color: #66b1ff;
}

@keyframes record-pulse {
  0%, 100% { transform: scale(1); opacity: 1; }
  50% { transform: scale(1.12); opacity: 0.75; }
}

.im-main .chat-footer .footer-input {
  position: relative;
}

.im-main .chat-footer .footer-input textarea {
  width: 100%;
  height: 80px;
  border: none;
  outline: none;
  font-family: inherit;
  font-size: 14px;
  resize: none;
  color: #303133;
}

.im-main .chat-footer .footer-input textarea::placeholder {
  color: #c0c4cc;
}

.im-main .chat-footer .footer-input .translating-tip {
  position: absolute;
  inset: 0;
  z-index: 9;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  font-size: 14px;
  color: #409eff;
  background: rgba(255, 255, 255, 0.92);
  border-radius: 8px;
  pointer-events: none;
  backdrop-filter: blur(2px);
}

.im-main .chat-footer .footer-input .translating-tip .translating-tip-icon {
  color: #409eff;
}

.im-main .chat-footer .footer-input .input-lock-mask {
  position: absolute;
  inset: 0;
  background: rgba(255, 255, 255, 0.9);
  z-index: 10;
  display: flex;
  align-items: center;
  justify-content: center;
}

.im-main .chat-footer .footer-bottom {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.im-main .chat-footer .footer-bottom.is-group-chat {
  justify-content: flex-end;
}

.im-main .chat-footer .footer-bottom .status-indicator {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 22px;
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 500;
  line-height: 1;
  color: #606266;
  background: #f4f6f8;
  border: 1px solid #e8ebef;
}

.im-main .chat-footer .footer-bottom .status-indicator.visitor-online::before {
  content: '';
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #22c55e;
  box-shadow: 0 0 0 3px rgba(34, 197, 94, 0.14);
}

.im-main .chat-footer .footer-bottom .status-indicator.visitor-offline::before {
  content: '';
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #f56c6c;
  box-shadow: 0 0 0 3px rgba(245, 108, 108, 0.14);
}

.im-main .chat-footer .footer-bottom .status-indicator.reconnecting::before {
  content: '';
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #e6a23c;
  box-shadow: 0 0 0 3px rgba(230, 162, 60, 0.16);
}

.im-main .chat-footer .footer-bottom .status-indicator.visitor-online {
  color: #248a4f;
  background: #f0f9eb;
  border-color: #d8f0ce;
}

.im-main .chat-footer .footer-bottom .status-indicator.visitor-offline {
  color: #c45656;
  background: #fef0f0;
  border-color: #f8d8d8;
}

.im-main .chat-footer .footer-bottom .status-indicator.reconnecting {
  color: #9a6700;
  background: #fff7e8;
  border-color: #f3dfb8;
}

.im-main .chat-empty {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
}

.im-main .chat-empty .empty-holder {
  text-align: center;
  color: #c0c4cc;
}

.im-main .chat-empty .empty-holder i {
  font-size: 60px;
  margin-bottom: 10px;
}

/* 右键菜单 */
.custom-context-menu {
  position: fixed;
  z-index: 9999;
  background: #fff;
  border-radius: 4px;
  box-shadow: 0 2px 12px 0 rgba(0, 0, 0, 0.1);
  padding: 5px 0;
  margin: 0;
  list-style: none;
}
.custom-context-menu li {
  padding: 8px 20px;
  cursor: pointer;
  font-size: 14px;
  color: #606266;
}
.custom-context-menu li:hover {
  background: #ecf5ff;
  color: #409eff;
}

.custom-refresh-btn {
  font-size: 18px;
  padding: 8px;
}

.msg-bubble-wrapper-row {
  display: flex;
  align-items: center;
  width: 100%;
}

.im-main .message-container .message-wrapper.is-self .msg-bubble-wrapper-row {
  justify-content: flex-end;
}

.msg-send-failed-container {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-right: 12px;
}

.msg-send-pending-container {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  margin-right: 12px;
  flex-shrink: 0;
}

.send-loading-spinner {
  width: 16px;
  height: 16px;
  box-sizing: border-box;
  border: 2px solid rgba(64, 158, 255, 0.22);
  border-top-color: #409eff;
  border-radius: 50%;
  animation: send-loading-spin 0.8s linear infinite;
}

@keyframes send-loading-spin {
  to { transform: rotate(360deg); }
}

/* 群聊“对方已读”回执：气泡左侧的数量圆圈 + 已读人姓名 */
.msg-read-receipt {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-right: 10px;
  cursor: pointer;
  user-select: none;
  flex-shrink: 0;
}

.read-count-circle {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  box-sizing: border-box;
  border-radius: 8px;
  background: #c8cdd6;
  color: #ffffff;
  font-size: 11px;
  font-weight: 600;
  line-height: 16px;
  transition: background-color 0.15s ease;
}

.msg-read-receipt:hover .read-count-circle {
  background: #a9b0bd;
}

.read-names {
  font-size: 12px;
  color: #8f959e;
  max-width: 160px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.retry-popover {
  position: relative;
  background: #ffffff;
  border: 1px solid #e4e7ed;
  border-radius: 6px;
  padding: 5px 12px;
  color: #4663ed;
  font-size: 12px;
  cursor: pointer;
  user-select: none;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.05);
  white-space: nowrap;
  line-height: 1.4;
}

.retry-popover::after {
  content: '';
  position: absolute;
  right: -5px;
  top: 50%;
  transform: translateY(-50%) rotate(45deg);
  width: 8px;
  height: 8px;
  background: #ffffff;
  border-top: 1px solid #e4e7ed;
  border-right: 1px solid #e4e7ed;
}

.fail-icon-circle {
  width: 16px;
  height: 16px;
  background-color: #ff4d4f;
  border-radius: 50%;
  color: #ffffff;
  font-size: 11px;
  font-weight: bold;
  display: flex;
  align-items: center;
  justify-content: center;
  line-height: 1;
  cursor: pointer;
  user-select: none;
  flex-shrink: 0;
}
</style>

<style>
/* 翻译气泡全局样式（非 scoped，影响 el-popover） */
.translate-popover {
  padding: 16px !important;
  border-radius: 12px !important;
  box-shadow: 0 4px 24px rgba(0, 0, 0, 0.1) !important;
  border: none !important;
}

.translate-popover .popover-content .el-form-item {
  margin-bottom: 12px;
}

.translate-popover .popover-content .el-form-item .el-form-item__label {
  color: #333;
  font-weight: 500;
  font-size: 14px;
}

.translate-popover .popover-content .divider {
  height: 1px;
  background: #f0f0f0;
  margin: 16px 0;
}

.translate-popover .popover-content .setting-item {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  margin-bottom: 16px;
}

.translate-popover .popover-content .setting-item .item-info .label {
  font-size: 14px;
  color: #333;
  font-weight: 500;
  margin-bottom: 4px;
}

.translate-popover .popover-content .setting-item .item-info .sub-label {
  font-size: 12px;
  color: #999;
  line-height: 1.4;
}

.translate-popover .popover-content .preview-checkbox {
  margin: -8px 0 16px 0;
}

.translate-popover .popover-content .preview-checkbox .el-checkbox__label {
  font-size: 13px;
  color: #666;
}
</style>

<style>
/* 群聊“对方已读/未读”回执弹层（el-popover teleport 到 body，需全局样式） */
.msg-read-receipt-popover.el-popover {
  padding: 12px 0 8px;
  border-radius: 8px;
}

.msg-read-receipt-popover .read-receipt-tabs {
  display: flex;
  align-items: center;
  border-bottom: 1px solid #f0f0f0;
  padding: 0 12px 10px;
  margin-bottom: 6px;
}

.msg-read-receipt-popover .receipt-tab-item {
  flex: 1;
  display: flex;
  align-items: baseline;
  justify-content: center;
  gap: 4px;
  cursor: pointer;
  user-select: none;
  padding: 4px 0;
  position: relative;
  transition: color 0.2s ease;
}

.msg-read-receipt-popover .receipt-tab-item .tab-count {
  font-size: 18px;
  font-weight: 700;
  color: #8c8c8c;
  line-height: 1;
  transition: color 0.2s ease;
}

.msg-read-receipt-popover .receipt-tab-item .tab-label {
  font-size: 14px;
  font-weight: 500;
  color: #8c8c8c;
  line-height: 1;
  transition: color 0.2s ease;
}

.msg-read-receipt-popover .receipt-tab-item.is-active .tab-count,
.msg-read-receipt-popover .receipt-tab-item.is-active .tab-label {
  color: #1890ff;
}

.msg-read-receipt-popover .receipt-tab-item.is-active::after {
  content: '';
  position: absolute;
  bottom: -10px;
  left: 20%;
  width: 60%;
  height: 2px;
  background-color: #1890ff;
  border-radius: 1px;
}

.msg-read-receipt-popover .read-receipt-list {
  max-height: 260px;
  overflow-y: auto;
  padding: 0 4px;
}

.msg-read-receipt-popover .read-receipt-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  border-radius: 4px;
  transition: background-color 0.15s ease;
}

.msg-read-receipt-popover .read-receipt-item:hover {
  background-color: #f7f8fa;
}

.msg-read-receipt-popover .reader-avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  color: #fff;
  font-size: 13px;
  font-weight: 600;
  flex-shrink: 0;
}

.msg-read-receipt-popover .reader-avatar.is-customer {
  background: #67c23a !important;
}

.msg-read-receipt-popover .reader-name {
  flex: 1;
  min-width: 0;
  font-size: 14px;
  color: #1f2329;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.msg-read-receipt-popover .empty-receipt-hint {
  padding: 24px 0;
  text-align: center;
  font-size: 13px;
  color: #8c8c8c;
}
</style>
