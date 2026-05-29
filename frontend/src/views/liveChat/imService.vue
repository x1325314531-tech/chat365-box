<template>
  <div class="im-service-container">
    <div class="plugin-slide">
      <div class="plugin-slide-header">
        <div class="plusin-title">TalkNow</div>
      <div class="plugin-refresh" @click="handleRefresh">
        <svg 
          xmlns="http://www.w3.org/2000/svg" 
          viewBox="0 0 24 24" 
          :class="['refresh-icon', { 'is-loading': loading }]"
          fill="none" 
          stroke="currentColor" 
          stroke-linecap="round" 
          stroke-linejoin="round" 
          stroke-width="2"
        >
          <path d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
        </svg> 
      </div>
    </div>
      <div class="plugin-list" v-if="plugins.length>0">
        <div 
          v-for="item in plugins" 
          :key="item.id" 
          class="plugin-item"
          :class="{ 'is-active': activePluginId === item.id, }"
          @click="handleSelectPlugin(item)"
          :title="item.configName || item.name || '插件'"
        >
          <div class="plugin-avatar">
            <img :src="getPluginAvatar(item)" alt="" />
            <!-- <span class="plugin-status" :class="{ 'is-online': isPluginOnline(item) }"></span> -->
          </div>
          <div class="plugin-meta">
            <span class="plugin-name">{{ item.configName || item.name || '插件' }}</span>
            <span class="plugin-phone">{{ getPluginPhone(item) }}</span>
            <span class="plugin-platform">{{ getPluginPlatform(item) }}</span>
          </div>
          <!-- <MoreFilled class="plugin-more" /> -->
        </div>
      </div>
      <div class="plugin-empty" v-else> 暂无插件</div>
    </div>
    <div class="im-sidebar">
      <div class="sidebar-header">
        <el-input v-model="keyword" placeholder="搜索客户ID..." :prefix-icon="Search"  size="large" clearable/>
        <div class="filter-tabs">
          <el-radio-group v-model="statusFilter" size="mini">
            <el-radio-button label="all">全部</el-radio-button>
            <el-radio-button label="wait">待接入 ({{ waitCount }})</el-radio-button>
            <el-radio-button label="active">已接入</el-radio-button>
          </el-radio-group>
        </div>
      </div>

      <div class="im-session-list">
        <div
          v-for="item in filteredSessions"
          :key="item.id"
          class="session-item"
          :class="{ 'is-active': activeSession && activeSession.id === item.id }"
          @click="handleSelectSession(item)"
        >
          <el-badge :value="item.user2Unread" :hidden="!item.user2Unread || item.user2Unread <= 0" class="avatar-badge">
            <div class="avatar">{{ item.user1Id.substring(0, 1).toUpperCase() }}</div>
          </el-badge>
          <div class="session-info">
            <div class="info-top">
              <span class="pluginName" v-if="item.pluginName">{{ item.pluginName }}</span>
              <span class="nickname" :title="getSessionDisplayName(item)">{{ getSessionDisplayName(item) }}</span>
              <el-button type="text" class="remark-btn" @click.stop="handleEditRemark(item)">备注</el-button>
              <span class="time">{{ formatSessionTime(item) }}</span>
            </div>
            <div class="info-bottom">
              <span class="last-msg">
                <template v-if="item.lastMessageType == 1">[图片]</template>
                <template v-else-if="item.lastMessageType == 2">[文件]</template>
                <template v-else-if="item.lastMessageType == 3">[语音]</template>
                <template v-else-if="item.lastMessageType == 4">[视频]</template>
                <template v-else>{{ item.lastContent || '[新会话]' }}</template>
              </span>
              <div class="status-tag">
                <span v-if="!item.user2Id" class="dot-wait">待接入</span>
                <span v-else class="dot-active">服务中</span>
             
              </div>
        
            </div>
              <div class="address-info">
                <span class="label"> {{ getIpAddress(item, 'ipAddress') }} </span>
                <span class="label"> {{ getIpAddress(item, 'address') }} </span>
              </div>
          </div>
        </div>
         <div class="messages-empty" v-if="filteredSessions.length===0">暂无会话记录</div>
      </div>
    </div>

    <div class="im-main">
      <template v-if="activeSession">
        <div class="chat-header">
          <div class="header-user">
            <span class="title">正在与 {{activeSession.remark ? activeSession.remark:activeSession.user1Id }} 对话</span>
            <span v-if="activeSession.user2Id" class="sub-title">已接线</span>
            <span v-else class="sub-title wait">等待接线...</span>
          </div>
          <div class="header-ops">
               <div class="header-file">
                <div class="file-switch">
                <el-switch v-model="fileSwitch" class="ml-2" @change="handlenfileSwitch" style="--el-switch-on-color: #13ce66; --el-switch-off-color: #ff4949"/> 
                </div>
            <div class="file-refresh">
              <el-button :icon="Refresh" class="custom-refresh-btn"  circle  @click="handlenfileSwitchRefresh(activeSession)"></el-button>
            </div>
          </div>
            <div class="tools-translate">
              <a href="javascript:;" class="translate-toggle" :class="translateSettingForm.translateToggle  ? 'translate-close':'translate-open'" @click="handleTranslateToggle">
                <i class="iconfont " :class="translateSettingForm.translateToggle  ? 'icon-close':'icon-open'"></i>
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
                      <el-switch v-model="translateSettingForm.sendTranslate"  @change="saveTranslateConfig" />
                    </div>
                    
                    <div class="preview-checkbox">
                      <el-checkbox v-model="translateSettingForm.translatePreview"  @change="saveTranslateConfig">翻译预览</el-checkbox>
                    </div>

                    <div class="setting-item">
                      <div class="item-info">
                        <div class="label">接收翻译</div>
                        <div class="sub-label">将接收的消息翻译成我方语言</div>
                      </div>
                      <el-switch v-model="translateSettingForm.receiveTranslate"  @change="saveTranslateConfig" />
                    </div>
                    
                    <div class="divider"></div>
                       <div class="setting-item">
                      <div class="item-info">
                        <div class="label">关闭发送含中文的消息</div>
                        <div class="sub-label">关闭后禁止发送中文消息，禁止发送</div>
                      </div>
                      <el-switch v-model="translateSettingForm.sendMessageWithChinese"  @change="saveTranslateConfig" />
                    </div>
                    <!-- <div class="popover-footer">
                      <span class="label">翻译线路</span>
                      <span class="value">Google (SaleSmartly)</span>
                    </div> -->
                  </el-form>
                </div>
              <template #reference>
                <div class="translate-setting">
                  <i class="iconfont icon-setting"></i>
                </div>
              </template>
              </el-popover>
            </div>
            <el-button v-if="!activeSession.user2Id" type="primary" size="mini" round @click="handleAccept">接入会话
            </el-button>
            <el-button :icon="Refresh" size="mini" circle @click="handleSelectSession(activeSession)"
            ></el-button>
         
          </div>
          
        </div>

        <div ref="messageList" class="message-container" @scroll="handleScroll">
          <div v-if="pagination.loading" class="history-loading-status">
            <i class="el-icon-loading"></i> 正在加载历史记录...
          </div>
          <div v-if="!pagination.hasMore && messages.length > 0" class="history-none-status">
            已显示全部历史记录 
          </div>
          <div
            v-for="msg in messages"
            :key="msg.id || msg.tempId"
            class="message-wrapper"
            :class="[isSelf(msg) ? 'is-self' : 'is-other', { 'is-system': msg.messageType == 21 || msg.messageStatus == 2 }]"
            @contextmenu.prevent="isSelf(msg) && msg.messageStatus != 2 && handleContextMenu($event, msg)"
          >
            <div v-if="msg.messageType == 21" class="msg-system-text">
              <span>{{ msg.content }}</span>
            </div>

            <template v-else>
              <div class="msg-avatar" :class="getMsgAvatarTheme(msg)" :title="getMsgAvatarTitle (msg)">{{ getMsgAvatarLabel(msg) }}</div>
              <div class="msg-content-box">
                <div class="msg-bubble">
                  <div v-if="msg.messageType == 0 || !msg.messageType" class="text-content" :class="{'is-revoked': msg.messageStatus == 2}">
                    <template v-if="msg.translatedContent">
                      <div class="origin-text"> {{isSelf(msg) ? msg.translatedContent : `${msg.content}`}}</div>
                                            <div class="translated-text">
                        <template v-if="isSelf(msg)">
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

                  <el-image
                    v-else-if="msg.messageType == '1'"
                    :src="msg.content"
                    :preview-src-list="[msg.content]"
                    class="img-content"
                    fit="cover"
                  >
                  <template #error>
                    <div class="image-slot"><i class="el-icon-picture"></i></div>
                  </template>
                  </el-image>

                  <div v-else-if="msg.messageType == '2'" class="file-content">
                    <div class="file-info">
                      <i class="el-icon-document"></i>
                      <span class="file-name">{{ msg.content.split('/').pop() }}</span>
                    </div>
                    <el-link :href="msg.content" target="_blank" type="primary" :underline="false">下载文件</el-link>
                  </div>

                  <div v-else-if="msg.messageType == '3'" class="audio-content">
                    <audio :src="msg.content" controls style="height: 30px; max-width: 200px;"/>
                  </div>

                  <div v-else-if="msg.messageType == '4'" class="video-content">
                    <video :src="msg.content" controls style="max-width: 300px; border-radius: 4px;"/>
                  </div>
                </div>
                <div class="msg-meta">
                  {{ formatMsgTime(msg.createTime) }}
                  <span v-if="msg.messageStatus == 2" class="revoke-text">({{ isSelf(msg) ? (userInfo.name|| '我') : (activeSession?.remark || activeSession?.user1Id || '对方') }} 已撤回)</span>
                  <span v-else class="msg-status" :class="msg.readList ? 'is-read' : 'is-unread'">
                    {{ isSelf(msg) ? (msg.readList?'已读':'发送') : '已读' }} 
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
                <span>正在输入</span>
                <span class="typing-dots"><i></i><i></i><i></i></span>
                <span v-if="typingPreview.translating">翻译中...</span>
              </div>
            </div>
          </div>
        </div>

        <div class="chat-footer">
          <div class="footer-preview">
               <div v-if="translateSettingForm.translatePreview && previewTranslatedText" class="translate-preview-box" @dblclick="handlePreviewDblClick">
              <span class="preview-label">翻译预览：</span>
              <span v-if="!isEditingPreview" class="preview-text" style="cursor: text;">{{ previewTranslatedText }}</span>
              <div class="preview-input" v-else >
                <el-input 
                ref="previewInput" 
                type="textarea" 
                autosize 
                v-model="previewTranslatedText" 
                @blur="isEditingPreview = false" 
                @keydown.enter.prevent="sendFromPreview" 
                size="mini"
                placeholder="在此编辑译文，按回车直接发送"
              ></el-input>
              </div>
             
            </div>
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
              <el-icon :class="{ 'is-loading': uploadingImage }" :title="uploadingImage ? '图片上传中...' : '图片'":size="20"
>
    <component :is="uploadingImage ? Loading : Picture" />
  </el-icon>
            </el-upload>
            <el-upload :action="uploadUrl" :headers="headers" :show-file-list="false"
                       :on-success="(res) => handleUploadSuccess(res, '2')" name="file"
            >
             <el-icon title="文件" :size="20" class="folder-icon">
            <FolderAdd />
            </el-icon>
            </el-upload>
          </div>
          <div class="footer-input">
            <div v-if="!activeSession.user2Id" class="input-lock-mask">
              <el-button type="success" round size="large" @click="handleAccept">立即接线以发送消息</el-button>
            </div>
            <textarea v-model="messageText" placeholder="请输入消息内容..." @input="handleMessageInputChange" @keydown.enter.prevent="sendTextMessage"
            ></textarea>
         
            <div v-if="translatingInput" class="translating-tip">
              <el-icon class="translating-tip-icon is-loading" :size="20">
                <Loading />
              </el-icon>
              <span>翻译中...</span>
            </div>
          </div>
          <div class="footer-bottom">
            <span class="status-indicator" :class="wsStatus">{{
                wsStatus === 'connected' ? '服务已连接' : '重连中...'
              }}</span>
            <el-button type="primary" size="large" :disabled="translatingInput || !messageText.trim()" @click="sendTextMessage">发送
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
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted, onUnmounted, nextTick, watch } from 'vue';
import { 
  getLatestSessionList, getMessageList, readSession, acceptSession, 
  getLanguageList, imTranslation, editRemark, allowUpload, 
  disallowUpload, canUpload, revokeMessage, getPluginList,
  getAccountProfilesByIds, aiAgentChatTranslate
} from '@/api/box/imService';
import { getToken } from '@/utils/auth';
import { ElMessage, ElMessageBox } from 'element-plus';
import { Search, Refresh, Loading, Picture, FolderAdd, MoreFilled } from '@element-plus/icons-vue'
import defaultAvatar from '@/assets/svgs/defaultAvatar.svg';
import whatsappIcon from '@/assets/svgs/whatsapp.svg';
import { generateUUID } from '@/utils/utils'
// 状态变量
const loading =ref(false)
const keyword = ref('');
const statusFilter = ref('all');
const sessions = ref([]);
const plugins = ref([]);
const activePluginId = ref(null);
const messages = ref([]);
const activeSession = ref(null);
const messageText = ref('');
const ws = ref(null);
const wsStatus = ref('disconnected');
const heartbeatTimer = ref(null);
const fromType = ref('');
const fromId = ref('');
let isExpectedClose = false; // 标识是否为主动关闭，防止退出账号后 WS 死循环重连
const pendingSentContextIds = []; // 已发送消息的 contextId FIFO 队列，用于匹配服务端回包

// 获取用户信息 (兼容原有逻辑)
const userInfo = JSON.parse(localStorage.getItem('userInfo') || '{}');
const currentUserId = ref(userInfo.accountId || '114');

const uploadUrl = import.meta.env.VITE_BASE_API + '/app/upload';
const headers = { 'box-token': getToken() };

const translateDialogVisible = ref(false);
const languageLoading = ref(false);
const languageOptions = ref([]);

const translateSettingForm = reactive({
  sourceLanguage: 'zh',
  targetLanguage: 'en',
  translateToggle: true,
  sendTranslate: true,
  receiveTranslate: true,
  translatePreview: false,
  sendMessageWithChinese:true,
});

const isEditingPreview = ref(false);
const previewTranslatedText = ref('');
const translatingInput = ref(false);
const pendingOriginalText = ref('');
const pendingTranslatedText = ref('');
const uploadingImage = ref(false);
const typingPreview = reactive({
  sessionId: '',
  content: '',
  translatedContent: '',
  visible: false,
  translating: false
});
let typingHideTimer = null;
let typingTranslateTimer = null;
let typingTranslateVersion = 0;

const pagination = reactive({
  pageNum: 1,
  pageSize: 20,
  hasMore: true,
  loading: false
});

const remarkDialogVisible = ref(false);
const remarkSaving = ref(false);
const remarkForm = reactive({
  sessionId: null,
  remark: ''
});
const fileSwitch = ref(false);

// Template Refs
const messageList = ref(null);
const previewInput = ref(null);

// 计算属性
const filteredSessions = computed(() => {
  return sessions.value.filter(s => {
    const matchKey = String(s.user1Id).toLowerCase().includes(keyword.value.toLowerCase());
    if (statusFilter.value === 'wait') return matchKey && !s.user2Id;
    if (statusFilter.value === 'active') return matchKey && s.user2Id;
    return matchKey;
  });
});

const waitCount = computed(() => {
  return sessions.value.filter(s => !s.user2Id).length;
});
 const getIpAddress=(item,key) => { 
  try {
    const pluginProfiles = JSON.parse(item.pluginProfiles)
    console.log('ITEM Ip', pluginProfiles);
    return  pluginProfiles[key]  || ''

  } catch (e) {
    return  '';
  }
 };
const getPluginConfig = (item) => {
  if (!item?.configInfo) return {};
  try {
    return typeof item.configInfo === 'string' ? JSON.parse(item.configInfo) : item.configInfo;
  } catch (e) {
    return {};
  }
};

const getPluginPhone = (item) => {
  const config = getPluginConfig(item);
  return item.phone || item.phoneNumber || item.mobile || item.account ||
    config.phone || config.phoneNumber || config.mobile || config.account || '--';
};

const getPluginPlatform = (item) => {
  const config = getPluginConfig(item);
  return item.platform || config.platform || 'TalkNow';
};

const isPluginOnline = (item) => {
  const config = getPluginConfig(item);
  const value = item.onlineStatus ?? item.online_status ?? item.online ??
    config.onlineStatus ?? config.online_status ?? config.online;
  return value === true || value === 1 || value === '1' || value === 'true' || value === 'online';
};

const getPluginAvatar = (item) => {
   const config = getPluginConfig(item);
   return  config.merchantLogo ||defaultAvatar
} 

const getPluginUnreadTotal = (sessionList = []) => {
  return sessionList.reduce((total, session) => total + Number(session?.user2Unread || 0), 0);
};

const movePluginToFront = (pluginId) => {
  const pluginIndex = plugins.value.findIndex(item => String(item.id) === String(pluginId));
  if (pluginIndex <= 0) return;
  const [selectedPlugin] = plugins.value.splice(pluginIndex, 1);
  plugins.value.unshift(selectedPlugin);
};

const syncPluginUnreadCount = (pluginId, unreadCount) => {
  const targetPlugin = plugins.value.find(item => String(item.id) === String(pluginId));
  if (!targetPlugin) return;
  targetPlugin.unreadCount = Number(unreadCount || 0);
};

const syncActivePluginUnreadCount = () => {
  if (!activePluginId.value) return;
  syncPluginUnreadCount(activePluginId.value, getPluginUnreadTotal(sessions.value));
};

const contextMenuVisible = ref(false);
const contextMenuPosition = reactive({ top: 0, left: 0 });
const contextMenuMsg = ref(null);

const handleContextMenu = (e, msg) => {
  if (!isSelf(msg)) return;
  e.preventDefault();
  contextMenuVisible.value = true;
  contextMenuPosition.left = e.clientX;
  contextMenuPosition.top = e.clientY;
  contextMenuMsg.value = msg;
};

const closeContextMenu = () => {
  contextMenuVisible.value = false;
};

const handleRevoke = async () => {
  if (!contextMenuMsg.value || !contextMenuMsg.value.contextId) {
    ElMessage.warning('消息暂不支持撤回');
    return;
  }
  
  ElMessageBox.confirm(
    '撤回后，该消息将从所有人设备上删除 (注意，发送超过24小时的消息不可撤回)',
    '是否确定撤回消息？',
    {
      confirmButtonText: '确定撤回',
      cancelButtonText: '取消',
      type: 'warning',
      customClass: 'revoke-confirm-dialog',
      confirmButtonClass: 'revoke-confirm-btn',
      cancelButtonClass: 'revoke-cancel-btn'
    }
  ).then(async () => {
    try {
      await revokeMessage(contextMenuMsg.value.contextId);
      ElMessage.success('撤回成功');
      // 乐观更新
      contextMenuMsg.value.messageStatus = 2;
      idbUpsertMessage(activeSession.value.id, contextMenuMsg.value);
      closeContextMenu();
    } catch(e) {
      ElMessage.error('撤回失败');
    }
  }).catch(() => {
    closeContextMenu();
  });
};

// IndexedDB 逻辑
const openMsgDb = () => {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('IndexedDB not supported'));
      return;
    }
    const req = window.indexedDB.open('imServiceDb', 1);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('messages')) {
        const store = db.createObjectStore('messages', { keyPath: 'key' });
        store.createIndex('bySessionId', 'sessionId', { unique: false });
        store.createIndex('bySessionTime', ['sessionId', 'sortTime'], { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('open indexedDB failed'));
  });
};

const toSortTime = (t) => {
  if (!t) return 0;
  const n = Date.parse(t);
  return Number.isFinite(n) ? n : 0;
};

const normalizeSessionId = (sessionId) => sessionId == null ? '' : String(sessionId);

const getSessionDisplayName = (session) => {
  if (!session) return '';
  return session.remark || session.user1Id;
};

const normalizeMessageForCache = (sessionId, msg) => {
  const sid = normalizeSessionId(sessionId);
  const idPart = msg.id != null ? `id:${msg.id}` : `temp:${msg.tempId || Date.now()}`;
  const sortTime = toSortTime(msg.createTime) || Date.now();
  return {
    key: `${sid}:${idPart}`,
    sessionId: sid,
    sortTime,
    id: msg.id != null ? msg.id : null,
    tempId: msg.tempId || null,
    content: msg.content,
    translatedContent: msg.translatedContent || '',
    messageType: msg.messageType,
    sendId: msg.sendId,
    createTime: msg.createTime,
    contextId: msg.contextId || null,
    messageStatus: msg.messageStatus || 0
  };
};

const getMessageMergeKey = (msg) => {
  if (!msg) return '';
  if (msg.id != null) return `id:${msg.id}`;
  return `fallback:${msg.sendId || ''}:${msg.messageType || 0}:${msg.createTime || ''}:${msg.content || ''}`;
};

const isTextMessage = (msg) => msg.messageType == 0 || !msg.messageType;
const isSelf = (msg) => String(msg.sendId) === String(currentUserId.value);

const senderNameMap = ref({});

/** 会话接收方 ID：优先会话字段，否则取消息里的 recvId（与 WS 报文一致） */
const getSessionRecvId = (msg) => {
  const session = activeSession.value;
  if (!session) return msg?.recvId ?? '';
  return session.recvId ?? session.user1Id ?? msg?.recvId ?? '';
};

const needsSenderProfileLookup = (msg) => {
  if (!msg || isSelf(msg) || !activeSession.value || !msg.sendId) return false;
  const recvId = getSessionRecvId(msg);
  if (!recvId) return true;
  return String(msg.sendId) !== String(recvId);
};

const pickProfileName = (profile) =>
  profile?.name || profile?.nickname || profile?.accountName || profile?.userName || '';

const resolveSenderNames = async (list) => {
  if (!Array.isArray(list) || !list.length) return;
  const ids = [
    ...new Set(
      list
        .filter(needsSenderProfileLookup)
        .map((m) => String(m.sendId))
        .filter((id) => id && !senderNameMap.value[id])
    )
  ];
  console.log('ids',ids);
  const multipartServiceId = activeSession.value.multipartServiceId;
  const serviceIdArr = multipartServiceId?.includes(',') ? multipartServiceId.split(',').filter(Boolean):[multipartServiceId].filter(Boolean);
  // 2. 过滤出存在于 serviceIdArr 中的元素
  let matchedIds = ids.filter(id => serviceIdArr.includes(id));
  
  if (!matchedIds.length) return;
  try {
    console.log('DDDD', activeSession.value );
    
    const res = await getAccountProfilesByIds(matchedIds);
    console.log('res客户名称',res );
    
    const profiles = Array.isArray(res.data) ? res.data : (res.data?.records || []);
    if (!profiles.length) return;
    const next = { ...senderNameMap.value };
    profiles.forEach((p) => {
      const id = String(p.accountId ?? p.id ?? '');
      const name = pickProfileName(p);
      if (id && name) next[id] = name;
    });
    senderNameMap.value = next;
  } catch (e) {
    console.warn('查询发送者资料失败', e);
  }
};

const getMsgAvatarLabel = (msg) => {
  if (isSelf(msg)) return 'ME';
  const sendId = String(msg.sendId || '');
  const profileName = senderNameMap.value[sendId];
  if (profileName) {
    return profileName.length <= 2
      ? profileName
      : profileName.substring(0, 1).toUpperCase();
  }
  const recvId = getSessionRecvId(msg);
  if (recvId && String(recvId) === sendId) {
    // const label = activeSession.value.remark || activeSession.value.user1Id || 'U';
    // return String(label).substring(0, 1).toUpperCase();
  }
  return 'U';
};

const getMsgAvatarTitle = (msg) => {
  if (isSelf(msg)) return 'ME';
  const sendId = String(msg.sendId || '');
  const profileName = senderNameMap.value[sendId];
  if (profileName) {
    return profileName
  }
  const recvId = getSessionRecvId(msg);
  if (recvId && String(recvId) === sendId) {
    // const label = activeSession.value.remark || activeSession.value.user1Id || 'U';
    // return String(label).substring(0, 1).toUpperCase();
  }
  return 'U';
};

const getMsgAvatarTheme = (msg) => {
  if (isSelf(msg)) return 'ME';
  const sendId = String(msg.sendId || '');
  const profileName = senderNameMap.value[sendId];
  if (profileName) {
    return  'is-customer'  
  }
  return 'is-other';

};
const mergeServerMessagesWithCache = (serverMessages, cachedMessages) => {
  const cachedMap = new Map();
  const cachedTranslatedMap = new Map();
  (cachedMessages || []).forEach(item => {
    cachedMap.set(getMessageMergeKey(item), item);
    if (isTextMessage(item) && item.translatedContent) {
      const translatedKey = `${item.sendId || ''}:${item.translatedContent}`;
      cachedTranslatedMap.set(translatedKey, item);
    }
  });
  return (serverMessages || []).map(item => {
    if (!isTextMessage(item)) return item;
    let cached = cachedMap.get(getMessageMergeKey(item));
    if (!cached && isSelf(item)) {
      const translatedKey = `${item.sendId || ''}:${item.content || ''}`;
      cached = cachedTranslatedMap.get(translatedKey);
    }
    if (!cached) return item;
    return {
      ...item,
      content: cached.content || item.content,
      translatedContent: cached.translatedContent || item.translatedContent || ''
    };
  });
};

const idbGetSessionMessages = async (sessionId) => {
  const sid = normalizeSessionId(sessionId);
  if (!sid) return [];
  try {
    const db = await openMsgDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(['messages'], 'readonly');
      const store = tx.objectStore('messages');
      const index = store.index('bySessionTime');
      const range = window.IDBKeyRange.bound([sid, 0], [sid, Number.MAX_SAFE_INTEGER]);
      const req = index.getAll(range);
      req.onsuccess = () => {
        const rows = req.result || [];
        resolve(
          rows
            .sort((a, b) => (a.sortTime || 0) - (b.sortTime || 0))
            .map(r => ({
              id: r.id,
              tempId: r.tempId,
              content: r.content,
              translatedContent: r.translatedContent,
              messageType: r.messageType,
              sendId: r.sendId,
              createTime: r.createTime,
              contextId: r.contextId,
              messageStatus: r.messageStatus
            }))
        );
      };
      req.onerror = () => reject(req.error || new Error('getAll failed'));
      tx.oncomplete = () => db.close();
    });
  } catch (e) {
    return [];
  }
};

const idbUpsertMessage = async (sessionId, msg) => {
  const sid = normalizeSessionId(sessionId);
  if (!sid) return;
  try {
    const db = await openMsgDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(['messages'], 'readwrite');
      const store = tx.objectStore('messages');
      const row = normalizeMessageForCache(sid, msg);
      store.put(row);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('put failed'));
    });
    db.close();
  } catch (e) { /* ignore */ }
};

const idbReplaceSessionMessages = async (sessionId, msgs) => {
  const sid = normalizeSessionId(sessionId);
  if (!sid) return;
  try {
    const db = await openMsgDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(['messages'], 'readwrite');
      const store = tx.objectStore('messages');
      const index = store.index('bySessionId');
      const range = window.IDBKeyRange.only(sid);
      const delReq = index.openCursor(range);
      delReq.onsuccess = (e) => {
        const cursor = e.target.result;
        if (cursor) {
          cursor.delete();
          cursor.continue();
        } else {
          (msgs || []).forEach(m => {
            store.put(normalizeMessageForCache(sid, m));
          });
        }
      };
      delReq.onerror = () => reject(delReq.error || new Error('cursor failed'));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('tx failed'));
    });
    db.close();
  } catch (e) { /* ignore */ }
};

// 翻译设置逻辑
const getTranslateSettingCacheKey = (sessionId) => `imService:translateSetting:${String(sessionId || '')}`;

const loadTranslateSettingCache = (sessionId) => {
  if (!sessionId) return;
  try {
    const raw = localStorage.getItem(getTranslateSettingCacheKey(sessionId));
    if (!raw) {
      Object.assign(translateSettingForm, {
        sourceLanguage: 'zh',
        targetLanguage: 'en',
        translateToggle: true,
        sendTranslate: true,
        receiveTranslate: true,
        translatePreview: false
      });
      return;
    }
    const parsed = JSON.parse(raw) || {};
    Object.assign(translateSettingForm, parsed);
  } catch (e) {
    console.error('加载翻译配置失败:', e);
  }
};

const persistTranslateSettingCache = (sessionId) => {
  if (!sessionId) return;
  try {
    localStorage.setItem(getTranslateSettingCacheKey(sessionId), JSON.stringify(translateSettingForm));
  } catch (e) {
    console.error('保存翻译配置失败:', e);
  }
};

// 业务方法
const loadSessions = async (params = {}) => {
  if (!getToken()) return; // 账号已退出，不发起请求
  const res = await getLatestSessionList(params);
  sessions.value = res.data || [];
  syncActivePluginUnreadCount();
};

const loadPlugins = async () => {
  if (!getToken()) return;
  try {
    const res = await getPluginList();
    const pluginList = res.data || [];
    plugins.value = pluginList;
    if (!pluginList.length) {
      activePluginId.value = null;
      fromType.value = '';
      fromId.value = '';
      return null;
    }
    const initialPlugin = pluginList[0];
    activePluginId.value = initialPlugin.id;
    fromType.value = initialPlugin.fromType;
    fromId.value = initialPlugin.id;
    movePluginToFront(initialPlugin.id);
    return initialPlugin;
  } catch (e) {
    console.error('获取插件列表失败:', e);
    return null;
  }
};

const handleSelectPlugin = async (item) => {
  activePluginId.value = item.id;
  fromType.value = item.fromType;
  fromId.value = item.id;
  // movePluginToFront(item.id);
  await loadSessions({ fromType: item.fromType || '1', fromId: item.id || 15 });
  handleSelectSession(sessions.value[0]);
};

const handleEditRemark = (session) => {
  remarkForm.sessionId = session.id;
  remarkForm.remark = session.remark || '';
  remarkDialogVisible.value = true;
};

const submitRemark = async () => {
  if (!remarkForm.sessionId) return;
  remarkSaving.value = true;
  try {
    await editRemark({
      sessionId: remarkForm.sessionId,
      remark: remarkForm.remark || ''
    });
    const target = sessions.value.find(s => String(s.id) === String(remarkForm.sessionId));
    if (target) target.remark = remarkForm.remark || '';
    if (activeSession.value && String(activeSession.value.id) === String(remarkForm.sessionId)) {
      activeSession.value.remark = remarkForm.remark || '';
    }
    ElMessage.success('备注修改成功');
    remarkDialogVisible.value = false;
  } catch (e) {
    ElMessage.error('备注修改失败');
  } finally {
    remarkSaving.value = false;
  }
};

const scrollToBottom = () => {
  const el = messageList.value;
  if (el) el.scrollTop = el.scrollHeight;
};

const handleSelectSession = async (session) => {
  if(!session) return
  clearTypingPreview();
  activeSession.value = session;
  resetPendingTranslation();
  loadTranslateSettingCache(session && session.id);
  handlenfileSwitchRefresh(session);

  const cached = await idbGetSessionMessages(session && session.id);
  if (cached && cached.length) {
    messages.value = cached;
    resolveSenderNames(cached);
    nextTick(scrollToBottom);
  }

  pagination.pageNum = 1;
  pagination.hasMore = true;
  pagination.loading = false;

  const res = await getMessageList({ 
    sessionId: session.id, 
    pageNum: pagination.pageNum, 
    pageSize: pagination.pageSize 
  });
  const records = res.data.records || res.data || [];
  if (records.length < pagination.pageSize) {
    pagination.hasMore = false;
  }

  const orderedMessages = [...records].reverse();
  const mergedMessages = mergeServerMessagesWithCache(orderedMessages, cached);
  messages.value = await decorateMessagesForDisplay(mergedMessages);
  await idbReplaceSessionMessages(session && session.id, messages.value);
  nextTick(scrollToBottom);

  if (session.user2Unread > 0) {
    await readSession(session.id).catch(() => {});
    session.user2Unread = 0;
    syncActivePluginUnreadCount();
  }
};

const saveTranslateConfig = () => {
  if (activeSession.value && activeSession.value.id) {
    persistTranslateSettingCache(activeSession.value.id);
  }
};

const handleTranslateToggle = () => {
  translateSettingForm.translateToggle = !translateSettingForm.translateToggle;
  saveTranslateConfig();
};

const loadLanguageOptions = async () => {
  languageLoading.value = true;
  try {
    const res = await getLanguageList({ pageNum: 1, pageSize: 1000 });
    languageOptions.value = res.data || [];
  } catch (e) {
    ElMessage.error('获取语言列表失败');
  } finally {
    languageLoading.value = false;
  }
};

const handleConfirmTranslateSetting = () => {
  translateDialogVisible.value = false;
  persistTranslateSettingCache(activeSession.value && activeSession.value.id);
  ElMessage.success('翻译设置已更新');
};

const handlenfileSwitch = async (val) => {
  if (!activeSession.value) return;
  try {
    if (val) {
      await allowUpload(activeSession.value.id);
      ElMessage.success('已允许客户端上传文件');
    } else {
      await disallowUpload(activeSession.value.id);
      ElMessage.success('已禁用客户端上传文件');
    }
  } catch (e) {
    ElMessage.error('操作失败');
    fileSwitch.value = !val;
  }
};

const handlenfileSwitchRefresh = async (session) => {
  if (!session || !session.id) return;
  try {
    const res = await canUpload(session.id);
    fileSwitch.value = !!(res.data);
  } catch (e) {
    console.error('获取上传权限失败:', e);
  }
};

const hasChinese = (text) => /[\u4e00-\u9fa5]/.test(text);

const isOnlyEmoji = async (text) => {
  const cleanText = text.trim();
  if (!cleanText) return false;
  const remainingText = cleanText.replace(/\p{Extended_Pictographic}/gu, '');
  return remainingText.length === 0;
};

const extractTranslatedText = (res) => {
  const data = res && res.data;
  if (!data) return '';
  if (typeof data === 'string') return data;
  return data.translatedText || data.translation ||data.translatedContent || data.result || data.text || '';
};

const translateText = async ({ text, targetLang, fromLang }) => {
  if (!text) return '';
  if (targetLang === fromLang) return text;
  if (await isOnlyEmoji(text)) return text;
  try {
    const res = await imTranslation({ text, targetLang, fromLang });
    const translated = extractTranslatedText(res);
    if (!translated) {
      ElMessage.warning('翻译结果为空，请重试');
      return '';
    }
    return translated;
  } catch (e) {
    ElMessage.error('翻译失败，请重试');
    return '';
  }
};
const handleRefresh =() => { 
    loadPlugins()

}
const clearTypingPreview = (sessionId = '') => {
  if (sessionId && typingPreview.sessionId && String(sessionId) !== String(typingPreview.sessionId)) return;
  if (typingHideTimer) clearTimeout(typingHideTimer);
  if (typingTranslateTimer) clearTimeout(typingTranslateTimer);
  typingTranslateVersion += 1;
  typingPreview.sessionId = '';
  typingPreview.content = '';
  typingPreview.translatedContent = '';
  typingPreview.visible = false;
  typingPreview.translating = false;
};

const getActionSessionId = (msgData) => {
  const actionData = msgData && typeof msgData.data === 'object' ? msgData.data : {};
  return String(
    msgData?.messageSessionId ||
    msgData?.privateSessionId ||
    msgData?.sessionId ||
    actionData.messageSessionId ||
    actionData.privateSessionId ||
    actionData.sessionId ||
    ''
  );
};

const getInputtingContent = (msgData) => {
  const actionData = msgData && msgData.data;
  if (typeof actionData === 'string') return actionData;
  if (actionData && typeof actionData === 'object') {
    return actionData.content || actionData.text || actionData.message || actionData.inputtingContent ||
      (typeof actionData.data === 'string' ? actionData.data : '');
  }
  return msgData?.content || msgData?.text || msgData?.message || msgData?.inputtingContent || '';
};

const translateTypingContent = async (content, version) => {
  if (!translateSettingForm.translateToggle || !translateSettingForm.receiveTranslate) return '';
  const fromLang = translateSettingForm.targetLanguage;
  const targetLang = translateSettingForm.sourceLanguage;
  if (!fromLang || !targetLang || fromLang === targetLang || await isOnlyEmoji(content)) return '';

  try {
    const history=[];
    // if(messages.value.length){ 
    //   history = messages.value.map(item=>{
    //     return {
    //       role:item.type==='user'?'user':'assistant',
    //       content:item.content
    //     }
    //   })
    // }

const data= {
      content: content,
      targetLanguage: targetLang || 'en',
      validationLevel: 'rules',
      englishDialect: 'british',
      modelName: 'Gemini',
      history: []
    };
   console.log('AI翻译参数', data);
   
    const res = await aiAgentChatTranslate(data);
    console.log('AI翻译结果', res);
   
    if (version !== typingTranslateVersion) return '';
    return extractTranslatedText(res);
  } catch (e) {
    console.error('Inputting translation failed:', e);
    return '';
  }
};

const handleInputtingMessage = (msgData) => {
  const activeSid = activeSession.value ? String(activeSession.value.id) : '';
  if (!activeSid) return;

  const actionSid = getActionSessionId(msgData);
  if (actionSid && actionSid !== activeSid) return;

  const content = String(getInputtingContent(msgData) || '').trim();
  if (!content) {
    clearTypingPreview(actionSid || activeSid);
    return;
  }

  typingPreview.sessionId = actionSid || activeSid;
  typingPreview.content = content;
  typingPreview.translatedContent = '';
  typingPreview.visible = true;
  typingPreview.translating = false;

  if (typingHideTimer) clearTimeout(typingHideTimer);
  typingHideTimer = setTimeout(() => clearTypingPreview(typingPreview.sessionId), 5000);
  nextTick(scrollToBottom);

  if (typingTranslateTimer) clearTimeout(typingTranslateTimer);
  const version = ++typingTranslateVersion;
  typingTranslateTimer = setTimeout(async () => {
    typingPreview.translating = true;
    const translatedContent = await translateTypingContent(content, version);
    if (version !== typingTranslateVersion || typingPreview.content !== content) return;
    typingPreview.translatedContent = translatedContent;
    typingPreview.translating = false;
    nextTick(scrollToBottom);
  }, 300);
};

const decorateIncomingMessage = async (msg) => {
  if (!isTextMessage(msg)) return msg;
  const sourceLang = translateSettingForm.sourceLanguage;
  const targetLang = translateSettingForm.targetLanguage;
  
  if (!translateSettingForm.translateToggle || !translateSettingForm.receiveTranslate) return msg;
  if (!sourceLang || !targetLang || sourceLang === targetLang || msg.translatedContent) return msg;

  if (isSelf(msg)) {
    const originalContent = await translateText({
      text: msg.content,
      targetLang: sourceLang,
      fromLang: targetLang
    });
    if (!originalContent) return msg;
    return { ...msg, content: originalContent, translatedContent: msg.content };
  }

  const translatedContent = await translateText({
    text: msg.content,
    targetLang: sourceLang,
    fromLang: targetLang
  });
  if (!translatedContent) return msg;
  return { ...msg, translatedContent };
};

const decorateMessagesForDisplay = async (list) => {
  const decorated = await Promise.all(list.map(item => decorateIncomingMessage(item)));
  await resolveSenderNames(decorated);
  return decorated;
};

let previewTimer = null;
const handleMessageInputChange = () => {
  const current = (messageText.value || '').trim();
  if (pendingTranslatedText.value && current !== pendingTranslatedText.value.trim()) {
    resetPendingTranslation();
  }
  
  if (translateSettingForm.translatePreview && current) {
    if (previewTimer) clearTimeout(previewTimer);
    previewTimer = setTimeout(async () => {
      if (!messageText.value.trim()) {
        previewTranslatedText.value = '';
        return;
      }
      const translated = await translateText({
        text: messageText.value.trim(),
        targetLang: translateSettingForm.targetLanguage,
        fromLang: translateSettingForm.sourceLanguage
      });
      previewTranslatedText.value = translated;
    }, 800);
  } else {
    previewTranslatedText.value = '';
  }
};

const resetPendingTranslation = () => {
  pendingOriginalText.value = '';
  pendingTranslatedText.value = '';
  translatingInput.value = false;
};

const handlePreviewDblClick = () => {
  isEditingPreview.value = true;
  nextTick(() => {
    if (previewInput.value) {
      previewInput.value.focus();
    }
  });
};

const updateSidebarLastMsg = (content, type) => {
  const current = sessions.value.find(s => String(s.id) === String(activeSession.value.id));
  if (current) {
    current.lastContent = content;
    current.lastMessageType = type;
    current.lastTime = new Date().toISOString();
  }
};

const sendMsg = (content, type = '0', options = {}) => {
  if (!content || !activeSession.value) return;

  // 拦截中文消息
  if (type === '0' && !translateSettingForm.sendMessageWithChinese && hasChinese(content)) {
    ElMessage.warning('已关闭禁止发送含中文的消息');
    return;
  }
  const uuid=  generateUUID()
  let contextId = `${activeSession.value.id}-${uuid}`
  pendingSentContextIds.push(contextId); // 入队：等待服务端回包后出队替换 temp 消息
  const payload = {
    content: content,
     messageType: String(type),
     privateSessionId: activeSession.value.id,
     contextId: contextId

  };

  if (ws.value && ws.value.readyState === WebSocket.OPEN) {
    ws.value.send(JSON.stringify(payload));
  }

  const temp = {
    tempId: Date.now(),
    content: options.originalContent || content,
    translatedContent: options.translatedContent || '',
    messageType: type,
    sendId: currentUserId.value,
    createTime: new Date().toLocaleString().replace(/\//g, '-'),
    contextId: contextId
  };
  console.log('temp', typeof type, temp);
  
  messages.value.push(temp);
  idbUpsertMessage(activeSession.value.id, temp);
  updateSidebarLastMsg(content, type);
  messageText.value = '';
  resetPendingTranslation();
  nextTick(scrollToBottom);
};

const sendFromPreview = () => {
  isEditingPreview.value = false;
  const translatedText = (previewTranslatedText.value || '').trim();
  const originalText = (messageText.value || '').trim();
  if (!translatedText) return;
  
  sendMsg(translatedText, '0', {
    originalContent: originalText || translatedText,
    translatedContent: translatedText
  });
  previewTranslatedText.value = '';
};

const handleUploadStart = (type) => {
  if (type === '1') uploadingImage.value = true;
};

const handleUploadSuccess = (res, type) => {
  if (type === '1') uploadingImage.value = false;
  if (res.code === 200) {
    const url = res.data?.cdnUrl || res.data;
    sendMsg(url, type);
  } else {
    ElMessage.error('上传失败: ' + (res.msg || '未知错误'));
  }
};

const handleUploadError = (type) => {
  if (type === '1') uploadingImage.value = false;
  ElMessage.error('上传出错，请检查网络');
};

const handleAccept = async () => {
  const res = await acceptSession(activeSession.value.id);
  if (res.code === 200) {
    ElMessage.success('接线成功');
    activeSession.value.user2Id = currentUserId.value;
  }
};

const startHeartbeat = () => {
  heartbeatTimer.value = setInterval(() => {
    if (ws.value?.readyState === WebSocket.OPEN) {
      ws.value.send(JSON.stringify({ messageType: '-1', content: 'ping' }));
    }
  }, 30000);
};

const stopHeartbeat = () => {
  if (heartbeatTimer.value) clearInterval(heartbeatTimer.value);
};

const onWSMessage = async (msgData) => {
  console.log('接收消息-原始数据', msgData);
  
  // 1. 过滤空值与心跳等非对象类型（如格式 1 'pong'），严防误入普通消息渲染分支
  if (!msgData || typeof msgData !== 'object' || msgData.messageType == '-1') return;

  const activeSid = activeSession.value ? String(activeSession.value.id) : null;
  const action = msgData.action;

  // 2. 兼容提取：不论是在最外层还是嵌套在 data 内层中，提取最精准的 incomingSid
  const incomingSid = String(
    msgData.messageSessionId || 
    msgData.privateSessionId || 
    (msgData.data && typeof msgData.data === 'object' ? (msgData.data.messageSessionId || msgData.data.privateSessionId) : '') ||
    ''
  );
  
  // 对于已读事件，readId 是一个数字或字符串形式的会话 ID
  const readId = String(msgData.data && typeof msgData.data !== 'object' ? msgData.data : '');

  switch (action) {
    case 'INPUTTING':
      // 正在输入（处理方法内部已实现对 data 的自动读取）
      handleInputtingMessage(msgData);
      break;

    case 'READ_CLEAR':
      // 客服已读
      if (activeSid && readId === activeSid) {
        messages.value.forEach(m => {
          if (isSelf(m) && !m.readList) {
            m.readList = true;
          }
        });
      }
      break;

    case 'REVOKE': {
      const sid = incomingSid || activeSid;
      // 兼容最外层与内层 data 对象的 contextId, id, messageId 提取进行精准撤回
      const targetMsg = messages.value.find(m => {
        const msgId = msgData.id || msgData.messageId || (msgData.data && typeof msgData.data === 'object' ? (msgData.data.id || msgData.data.messageId) : null);
        const msgContextId = msgData.contextId || (msgData.data && typeof msgData.data === 'object' ? msgData.data.contextId : null) || (typeof msgData.data === 'string' ? msgData.data : null);
        
        return (msgContextId && m.contextId === msgContextId) || 
               (msgId && m.id === msgId) ||
               (msgData.messageId && m.contextId === msgData.messageId);
      });
      if (targetMsg) {
        targetMsg.messageStatus = 2;
        idbUpsertMessage(sid, targetMsg);
      }
      break;
    }

    case 'VISITOR_ONLINE':
    case 'SESSION_TAKEN':
      // 进线 与 客服接线（重新加载会话列表）
      await loadSessions({ fromType: fromType.value || '1', fromId: activePluginId.value || 15 });
      break;

    case 'CHAT_MSG':
    default: {
      // 3. 核心解包：针对普通新消息，若是含有内层 data 对象，自动解包获取真实的消息主体
      const realMsg = (msgData.data && typeof msgData.data === 'object') ? msgData.data : msgData;
      
      const sIndex = sessions.value.findIndex(s => String(s.id) === incomingSid);
      
      if (sIndex !== -1) {
        const target = sessions.value[sIndex];
        target.lastContent = realMsg.content;
        target.lastTime = realMsg.createTime;
        target.lastMessageType = realMsg.messageType;
        if (incomingSid !== activeSid) {
          target.user2Unread = (target.user2Unread || 0) + 1;
        }
        const row = sessions.value.splice(sIndex, 1)[0];
        sessions.value.unshift(row);
        syncActivePluginUnreadCount();
      } else {
        await loadSessions({ fromType: fromType.value || '1', fromId: activePluginId.value || 15 });
      }

      if (activeSid && incomingSid === activeSid) {
        clearTypingPreview(activeSid);

        // ── 情形一：自己发的消息（服务端回包），从 FIFO 队列出队匹配 temp 消息 ──
        if (isSelf(realMsg) && pendingSentContextIds.length > 0) {
          const pendingCtx = pendingSentContextIds.shift(); // FIFO 出队
          const displayMsg = await decorateIncomingMessage(realMsg);
          // displayMsg.readList = true;
          // await 后再次查找，防止 splice 位置偏移
          const reIdx = messages.value.findIndex(m => m.contextId === pendingCtx);
          if (reIdx !== -1) {
            messages.value.splice(reIdx, 1, displayMsg); // 原地替换 temp
          } else if (!messages.value.some(m => m.id != null && m.id === realMsg.id)) {
            // temp 已被别处清理，但消息未存在则补 push
            messages.value.push(displayMsg);
            nextTick(scrollToBottom);
          }
          await idbUpsertMessage(incomingSid, displayMsg);
          break; // 跳出 switch，不再走接收消息逻辑
        }

        // ── 情形二：对方发来的真实新消息 ──
        // 先检查（await 前），再 await，再二次检查（防止并发竞态双 push）
        if (!messages.value.some(m => m.id != null && m.id === realMsg.id)) {
          const displayMsg = await decorateIncomingMessage(realMsg);
          displayMsg.readList = true;
          // await 后二次确认，防止两次 onmessage 同时通过第一次检查
          if (!messages.value.some(m => m.id != null && m.id === realMsg.id)) {
            messages.value.push(displayMsg);
            await resolveSenderNames([displayMsg]);
            await idbUpsertMessage(incomingSid, displayMsg);
            nextTick(scrollToBottom);
            readSession(incomingSid).catch(() => {});
          }
        }
      }
      break;
    }
  }
};

const initWebSocket = () => {
  const token = getToken();
  if (!token) return; // 账号已退出，不建立连接
  isExpectedClose = false;
  const url = `${import.meta.env.VITE_BASE_API.replace('http', 'ws')}/ws/boxIm/${token}`;
  ws.value = new WebSocket(url);
  ws.value.onopen = () => {
    wsStatus.value = 'connected';
    startHeartbeat();
  };
  ws.value.onmessage = (e) => {
  
    const fullRes = JSON.parse(e.data);
    if (fullRes.messageType == '-1') return;
    console.log('eeeeee',  e)
    console.log('fullRes', fullRes)
    onWSMessage(fullRes.data || fullRes);
  };
  ws.value.onclose = () => {
    wsStatus.value = 'disconnected';
    stopHeartbeat();
    // 仅在非主动关闭且 Token 仍有效时才尝试重连
    if (!isExpectedClose && getToken()) {
      setTimeout(initWebSocket, 5000);
    }
  };
};

const closeWebSocket = () => {
  isExpectedClose = true; // 标记为主动关闭，阻止 onclose 触发重连
  stopHeartbeat();
  if (ws.value) ws.value.close();
};

const sendTextMessage = async () => {
  if (translatingInput.value) return;
  if (!messageText.value.trim()) return;
  
  if (!translateSettingForm.translateToggle || !translateSettingForm.sendTranslate) {
    sendMsg(messageText.value.trim(), '0');
    return;
  }

  if (!translateSettingForm.sourceLanguage || !translateSettingForm.targetLanguage) {
    ElMessage.warning('请先在翻译设置中选择来源语言和目标语言');
    return;
  }

  if (translateSettingForm.translatePreview) {
    let translatedText = (previewTranslatedText.value || '').trim();
    const originalText = messageText.value.trim();
    
    if (!translatedText) {
      translatingInput.value = true;
      translatedText = await translateText({
        text: originalText,
        targetLang: translateSettingForm.targetLanguage,
        fromLang: translateSettingForm.sourceLanguage
      });
      translatingInput.value = false;
    }
    
    if (!translatedText) return;
    
    sendMsg(translatedText, '0', {
      originalContent: originalText,
      translatedContent: translatedText
    });
    
    previewTranslatedText.value = '';
    return;
  }

  if (pendingTranslatedText.value && messageText.value.trim() === pendingTranslatedText.value.trim()) {
    const translatedText = pendingTranslatedText.value.trim();
    const originalText = pendingOriginalText.value.trim();
    sendMsg(translatedText, '0', {
      originalContent: originalText || translatedText,
      translatedContent: translatedText
    });
    return;
  }
  translatingInput.value = true;
  const originalText = messageText.value.trim();
  const translatedText = await translateText({
    text: originalText,
    targetLang: translateSettingForm.targetLanguage,
    fromLang: translateSettingForm.sourceLanguage
  });
  translatingInput.value = false;
  if (!translatedText) return;
  pendingOriginalText.value = originalText;
  pendingTranslatedText.value = translatedText;
  messageText.value = translatedText;
  ElMessage.success('已翻译，回车可发送译文');
};

const loadHistoryMessages = async () => {
  if (pagination.loading || !pagination.hasMore) return;
  
  pagination.loading = true;
  const nextPage = pagination.pageNum + 1;
  const el = messageList.value;
  const oldScrollHeight = el.scrollHeight;

  try {
    const res = await getMessageList({
      sessionId: activeSession.value.id,
      pageNum: nextPage,
      pageSize: pagination.pageSize
    });
    const records = res.data.records || res.data || [];
    if (records.length < pagination.pageSize) {
      pagination.hasMore = false;
    }
    if (records.length > 0) {
      const ordered = [...records].reverse();
      const decorated = await decorateMessagesForDisplay(ordered);
      messages.value = [...decorated, ...messages.value];
      pagination.pageNum = nextPage;
      nextTick(() => {
        el.scrollTop = el.scrollHeight - oldScrollHeight;
      });
    }
  } catch (e) {
    console.error('加载历史记录失败:', e);
  } finally {
    pagination.loading = false;
  }
};

const handleScroll = async (e) => {
  const el = e.target;
  if (el.scrollTop <= 0 && pagination.hasMore && !pagination.loading && activeSession.value) {
    await loadHistoryMessages();
  }
};

const formatSessionTime = (item) => {
  const t = item.lastTime || item.createTime || item.updateTime;
  if (!t) return '';
  const date = new Date(t.replace(/-/g, '/'));
  if (isNaN(date.getTime())) return t.substring(0, 5);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const hours = date.getHours().toString().padStart(2, '0');
  const minutes = date.getMinutes().toString().padStart(2, '0');
  const timeStr = `${hours}:${minutes}`;
  if (date >= today) return timeStr;
  if (date >= yesterday) return `昨天 ${timeStr}`;
  return `${(date.getMonth() + 1).toString().padStart(2, '0')}/${date.getDate().toString().padStart(2, '0')}`;
};

const formatMsgTime = (t) => {
  if (!t) return '';
  return t.includes(' ') ? t.split(' ')[1].substring(0, 5) : t;
};

// 生命周期
onMounted(async () => {
  const initialPlugin = await loadPlugins();
  if (initialPlugin) {
    await loadSessions({ fromType: initialPlugin.fromType, fromId: initialPlugin.id });
  } else {
    sessions.value = [];
  }
  initWebSocket();
  loadLanguageOptions();
  window.addEventListener('click', closeContextMenu);
});

onUnmounted(() => {
  window.removeEventListener('click', closeContextMenu);
  clearTypingPreview();
  closeWebSocket();
});
</script>
<style scoped>
.im-service-container {
  --sidebar-bg: #ffffff;
  --chat-bg: #f5f7fa;
  --primary: #409eff;
  --text-main: #303133;
  --text-sub: #909399;
  --border-color: #ebeef5;
  
  display: flex;
  height:100%;
  background: #fff;
  border: 1px solid var(--border-color);
  border-radius: 12px;
  overflow: hidden;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.05);
}

.plugin-slide {
  flex: 0 0 268px;
  width: 268px;
  background: #f1f9fe;
  border-right: 1px solid #d5e2eb;
  display: flex;
  flex-direction: column;
  position: relative;
}
.plugin-slide-header { 
  display: flex;
justify-content: space-between;
align-items: center;
padding: 17px 17px 0;
border-bottom: 1px solid #D3D9DF;
margin-bottom: 8px;
font-size: 14px;
font-weight: 600;
color: #333;
line-height: 16px;
white-space: nowrap;
text-align: left;
}
.plusin-title {
    font-size: 16px;
    color: #00b66f;
    font-weight: 500;
}
.plugin-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 17px 17px 0;
  overflow-y: auto;
  scrollbar-width: none;
}
.plugin-list::-webkit-scrollbar {
  display: none;
}
.plugin-empty{
   display: flex;
   align-items: center;
   justify-content: center;
   color: #909399;
   font-size: 14px;
   line-height: 16px;
   white-space: nowrap;
   height: 100%;
}
.plugin-item {
  position: relative;
  display: flex;
  align-items: center;
  cursor: pointer;
  gap: 14px;
  min-height: 87px;
  padding: 13px 16px 13px 15px;
  box-sizing: border-box;
  transition: background-color 0.18s, box-shadow 0.18s;
  border-bottom: 1px solid #D3D9DF;
  margin-bottom: 8px;
}

.plugin-item:hover {
  box-shadow: 0 6px 12px rgba(20, 53, 77, 0.08);
      background-color: rgba(255, 255, 255, 0.4);
    border-radius: 12px;
}

.plugin-item.is-active {
      background-color: #ffffff;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.05);
    border: 1px solid transparent;
    border-radius: 12px;
}

.plugin-item.is-active::before {
  content: '';
  position: absolute;
  left: -17px;
  top: 0;
  height: 100%;
  width: 3px;
  background: transparent;
}

.plugin-avatar {
  position: relative;
  width: 41px;
  height: 41px;
  flex: 0 0 41px;
}

.plugin-avatar img {
  display: block;
  width: 41px;
  height: 41px;
  border-radius: 50%;
}

.plugin-status {
  position: absolute;
  right: 0;
  bottom: 0;
  width: 12px;
  height: 12px;
  border: 2px solid #fff;
  border-radius: 50%;
  background: #c6cbd3;
  box-sizing: content-box;
}

.plugin-status.is-online {
  background: #29cf70;
}

.plugin-meta {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  justify-content: center;
  align-self: stretch;
  padding-top: 1px;
}

.plugin-name {
  max-width: 115px;
  margin-bottom: 7px;
  color: #0088ff;
  font-size: 14px;
  line-height: 16px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
    text-align: left;
}

.plugin-phone,
.plugin-platform {
  color: #98a3af;
  font-size: 12px;
  line-height: 16px;
  white-space: nowrap;
  text-align: left;
}

.plugin-platform {
  color: #667085;
}

.plugin-more {
  width: 17px;
  height: 17px;
  flex: 0 0 17px;
  align-self: flex-start;
  margin-top: 10px;
  color: #adc1d1;
}

.plugin-divider {
  height: 1px;
  margin: 7px 17px 0;
  background: #d3dfe7;
}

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

/* 左侧边栏 */
.im-service-container .im-sidebar {
  width: 300px;
  background: var(--sidebar-bg);
  border-right: 1px solid var(--border-color);
  display: flex;
  flex-direction: column;
}

.im-service-container .im-sidebar .sidebar-header {
  padding: 16px;
  border-bottom: 1px solid #f0f2f5;
}

.im-service-container .im-sidebar .sidebar-header .filter-tabs {
  margin-top: 12px;
}

.im-service-container .im-sidebar .sidebar-header .filter-tabs :deep(.el-radio-group) {
  display: flex;
  width: 100%;
}

.im-service-container .im-sidebar .sidebar-header .filter-tabs :deep(.el-radio-group) .el-radio-button {
  flex: 1;
}

.im-service-container .im-sidebar .sidebar-header .filter-tabs :deep(.el-radio-group) .el-radio-button .el-radio-button__inner {
  width: 100%;
}

.im-service-container .im-sidebar .im-session-list {
  flex: 1;
  overflow-y: auto;
}
.messages-empty { 
  display: flex;
  justify-content: center;
  align-items: center;
  height: 100%;
  color: var(--text-sub);
  font-size: 14px;
}
.im-service-container .im-sidebar .im-session-list .session-item {
  display: flex;
  padding: 14px;
  cursor: pointer;
  transition: background 0.2s;
  border-bottom: 1px solid #fafafa;
}

.im-service-container .im-sidebar .im-session-list .session-item:hover {
  background: #f9fbff;
}

.im-service-container .im-sidebar .im-session-list .session-item.is-active {
  background: #edf5ff;
}

.im-service-container .im-sidebar .im-session-list .session-item .avatar {
  width: 44px;
  height: 44px;
  border-radius: 8px;
  background: linear-gradient(135deg, var(--primary), #66b1ff);
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: bold;
  font-size: 18px;
}

.im-service-container .im-sidebar .im-session-list .session-item .session-info {
  flex: 1;
  margin-left: 12px;
  min-width: 0;
}

.im-service-container .im-sidebar .im-session-list .session-item .session-info .info-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 6px;
}

.im-service-container .im-sidebar .im-session-list .session-item .session-info .info-top .nickname {
  font-weight: 600;
  color: var(--text-main);
  font-size: 14px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
  text-align: left;
}

.im-service-container .im-sidebar .im-session-list .session-item .session-info .info-top .remark-btn {
  padding: 0;
  font-size: 12px;
  line-height: 1;
}

.im-service-container .im-sidebar .im-session-list .session-item .session-info .info-top .time {
  font-size: 11px;
  color: #c0c4cc;
}

.im-service-container .im-sidebar .im-session-list .session-item .session-info .info-bottom {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: 4px;
}
.address-info { 
  display: flex;
  flex-direction: column;
  align-items: baseline;
}
.address-info .label { 
font-size: 12px;
color:#909399;
}
.im-service-container .im-sidebar .im-session-list .session-item .session-info .info-bottom .last-msg {
  font-size: 12px;
  color: var(--text-sub);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
  margin-right: 8px;
  text-align: left;
}

.im-service-container .im-sidebar .im-session-list .session-item .session-info .info-bottom .status-tag {
  font-size: 10px;
}

.im-service-container .im-sidebar .im-session-list .session-item .session-info .info-bottom .status-tag .dot-wait {
  color: #f56c6c;
  background: #fef0f0;
  padding: 1px 4px;
  border-radius: 4px;
}

.im-service-container .im-sidebar .im-session-list .session-item .session-info .info-bottom .status-tag .dot-active {
  color: #67c23a;
  background: #f0f9eb;
  padding: 1px 4px;
  border-radius: 4px;
}

/* 主聊天区 */
.im-service-container .im-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  background: var(--chat-bg);
}

.im-service-container .im-main .chat-header {
  height: 60px;
  padding: 0 20px;
  background: #fff;
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid var(--border-color);
}
.im-service-container .im-main .chat-header .header-user{ 
    display: flex;
    align-items: baseline;
    flex-direction: column;
}

.im-service-container .im-main .chat-header .header-user .title {
  font-weight: 600;
  font-size: 15px;
  color: var(--text-main);
  display: block;
}

.im-service-container .im-main .chat-header .header-user .sub-title {
  font-size: 12px;
  color: #67c23a;
}

.im-service-container .im-main .chat-header .header-user .sub-title.wait {
  color: #e6a23c;
}

.im-service-container .im-main .chat-header .header-ops {
  display: flex;
  align-items: center;
  gap: 10px;
}

.im-service-container .im-main .chat-header .header-file {
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-radius: 8px;
  overflow: hidden;
  height: 32px;
  border: 1px solid rgba(70, 99, 237, 0.1);
  padding: 0 16px;
}

.im-service-container .im-main .chat-header .header-file .file-refresh {
  margin-left: 20px;
}

.im-service-container .im-main .chat-header .tools-translate {
  display: flex;
  align-items: center;
  border-radius: 8px;
  overflow: hidden;
  height: 32px;
  border: 1px solid rgba(70, 99, 237, 0.1);
}

.im-service-container .im-main .chat-header .tools-translate .translate-toggle {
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

.im-service-container .im-main .chat-header .tools-translate .translate-toggle:hover {
  background-color: #dbe3ff;
}

.im-service-container .im-main .chat-header .tools-translate .translate-toggle .iconfont {
  font-size: 16px;
}

.im-service-container .im-main .chat-header .tools-translate .translate-toggle span {
  font-size: 13px;
  font-weight: 500;
}

.im-service-container .im-main .chat-header .tools-translate .translate-open {
  color: #515a6e;
  font-weight: 400;
  background-color: #f2f3f5;
}

.im-service-container .im-main .chat-header .tools-translate .translate-setting {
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

.im-service-container .im-main .chat-header .tools-translate .translate-setting:hover {
  background-color: #ededed;
}

.im-service-container .im-main .chat-header .tools-translate .translate-setting .iconfont {
  font-size: 16px;
}

.im-service-container .im-main .chat-header .tools-translate .translate-setting::after {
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

.im-service-container .im-main .message-container {
  flex: 1;
  padding: 20px;
  overflow-y: auto;
}

.im-service-container .im-main .message-container .history-loading-status,
.im-service-container .im-main .message-container .history-none-status {
  text-align: center;
  font-size: 12px;
  color: #909399;
  padding-bottom: 15px;
}

.im-service-container .im-main .message-container .message-wrapper {
  display: flex;
  margin-bottom: 20px;
}

.im-service-container .im-main .message-container .message-wrapper.is-self {
  flex-direction: row-reverse;
}

.im-service-container .im-main .message-container .message-wrapper.is-self .msg-content-box {
  margin-right: 12px;
  align-items: flex-end;
}

.im-service-container .im-main .message-container .message-wrapper.is-self .msg-bubble {
  background: var(--primary);
  color: #fff;
  border-radius: 12px 12px 2px 12px;
}

.im-service-container .im-main .message-container .message-wrapper.is-self .msg-avatar {
  background: #409eff;
}

.im-service-container .im-main .message-container .message-wrapper.is-other .msg-content-box {
  margin-left: 12px;
  align-items: flex-start;
}

.im-service-container .im-main .message-container .message-wrapper.is-other .msg-bubble {
  background: #fff;
  color: var(--text-main);
  border-radius: 12px 12px 12px 2px;
}

.im-service-container .im-main .message-container .message-wrapper.is-other .msg-avatar {
  background: #909399;
}
 .is-customer  {
  background: #67c23a !important;
}

.im-service-container .im-main .message-container .message-wrapper.is-system {

}

.im-service-container .im-main .message-container .message-wrapper.is-system .msg-system-text span {
  background: rgba(0, 0, 0, 0.1);
  color: #fff;
  font-size: 11px;
  padding: 2px 12px;
  border-radius: 20px;
}

.im-service-container .im-main .message-container .message-wrapper .msg-avatar {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box {
  display: flex;
  flex-direction: column;
  max-width: 70%;
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-bubble {
  padding: 10px 14px;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.02);
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-bubble .text-content {
  font-size: 14px;
  line-height: 1.6;
  word-break: break-all;
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-bubble .text-content .translate-line {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-bubble .text-content .translate-icon {
  width: 14px;
  height: 14px;
  flex-shrink: 0;
  opacity: 0.85;
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-bubble .text-content .translate-value {
  word-break: break-all;
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-bubble .text-content.is-revoked {
  text-decoration: line-through;
  opacity: 0.8;
}

.revoke-text {
  color: #999;
  font-size: 12px;
  margin-left: 6px;
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-bubble .text-content .origin-text {
  margin-bottom: 4px;
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-bubble .text-content .translated-text {
  margin-top: 6px;
  padding-top: 6px;
  border-top: 1px dashed rgba(0, 0, 0, 0.05);
  font-size: 13px;
  opacity: 0.85;
}

.im-service-container .im-main .message-container .typing-preview .msg-bubble {
  border: 1px dashed #d9e7f7;
}

.im-service-container .im-main .message-container .typing-preview .typing-status {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 5px;
  font-size: 11px;
  color: var(--text-sub);
}

.im-service-container .im-main .message-container .typing-preview .typing-dots {
  display: inline-flex;
  gap: 3px;
}

.im-service-container .im-main .message-container .typing-preview .typing-dots i {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: currentColor;
  animation: typing-pulse 1s infinite ease-in-out;
}

.im-service-container .im-main .message-container .typing-preview .typing-dots i:nth-child(2) {
  animation-delay: 0.15s;
}

.im-service-container .im-main .message-container .typing-preview .typing-dots i:nth-child(3) {
  animation-delay: 0.3s;
}

@keyframes typing-pulse {
  0%, 80%, 100% { opacity: 0.3; transform: translateY(0); }
  40% { opacity: 1; transform: translateY(-2px); }
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-bubble .img-content {
  max-width: 240px;
  border-radius: 4px;
  display: block;
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-bubble .file-content {
  min-width: 180px;
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-bubble .file-content .file-info {
  display: flex;
  align-items: center;
  margin-bottom: 8px;
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-bubble .file-content .file-info i {
  font-size: 24px;
  margin-right: 8px;
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-bubble .file-content .file-info .file-name {
  font-size: 13px;
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-bubble .video-content video {
  max-width: 300px;
  border-radius: 4px;
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-bubble .audio-content audio {
  height: 32px;
  width: 220px;
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-meta {
  font-size: 11px;
  color: #c0c4cc;
  margin-top: 4px;
  display: flex;
  align-items: center;
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-meta .msg-status {
  margin-left: 6px;
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-meta .msg-status.is-read {
  color: #67c23a;
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-meta .msg-status.is-unread {
  color: #c0c4cc;
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-meta .msg-status .status-icon {
  margin-left: 2px;
}

.im-service-container .im-main .chat-footer {
  background: #fff;
  border-top: 1px solid var(--border-color);
}

.im-service-container .im-main .chat-footer .footer-preview {
  display: flex;
  align-items: center;
}

.im-service-container .im-main .chat-footer .footer-preview .translate-preview-box {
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

.im-service-container .im-main .chat-footer .footer-preview .translate-preview-box .preview-label {
  color: #909399;
  font-weight: 500;
}

.im-service-container .im-main .chat-footer .footer-preview .translate-preview-box .preview-text {
  color: #4663ed;
}

.im-service-container .im-main .chat-footer .footer-preview .translate-preview-box .preview-input {
  flex: 1;
}

.im-service-container .im-main .chat-footer .footer-body {
  padding: 12px 16px;
}

.im-service-container .im-main .chat-footer .footer-tools {
  display: flex;
  gap: 18px;
  margin-bottom: 8px;
}

.im-service-container .im-main .chat-footer .footer-tools i {
  font-size: 20px;
  color: #606266;
  cursor: pointer;
  transition: transform 0.2s;
}

.im-service-container .im-main .chat-footer .footer-tools i:hover {
  color: var(--primary);
  transform: scale(1.1);
}

.im-service-container .im-main .chat-footer .footer-input {
  position: relative;
}

.im-service-container .im-main .chat-footer .footer-input textarea {
  width: 100%;
  height: 80px;
  border: none;
  outline: none;
  font-family: inherit;
  font-size: 14px;
  resize: none;
  color: var(--text-main);
}

.im-service-container .im-main .chat-footer .footer-input textarea::placeholder {
  color: #c0c4cc;
}

.im-service-container .im-main .chat-footer .footer-input .translating-tip {
  position: absolute;
  inset: 0;
  z-index: 9;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  font-size: 14px;
  color: var(--primary);
  background: rgba(255, 255, 255, 0.92);
  border-radius: 8px;
  pointer-events: none;
  backdrop-filter: blur(2px);
}

.im-service-container .im-main .chat-footer .footer-input .translating-tip .translating-tip-icon {
  color: var(--primary);
}

.im-service-container .im-main .chat-footer .footer-input .input-lock-mask {
  position: absolute;
  inset: 0;
  background: rgba(255, 255, 255, 0.9);
  z-index: 10;
  display: flex;
  align-items: center;
  justify-content: center;
}

.im-service-container .im-main .chat-footer .footer-bottom {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.im-service-container .im-main .chat-footer .footer-bottom .status-indicator {
  font-size: 11px;
  color: #909399;
}

.im-service-container .im-main .chat-footer .footer-bottom .status-indicator.connected::before {
  content: '● ';
  color: #67c23a;
}

.im-service-container .im-main .chat-footer .footer-bottom .status-indicator.disconnected::before {
  content: '○ ';
  color: #f56c6c;
}

.im-service-container .im-main .chat-empty {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
}

.im-service-container .im-main .chat-empty .empty-holder {
  text-align: center;
  color: #c0c4cc;
}

.im-service-container .im-main .chat-empty .empty-holder i {
  font-size: 60px;
  margin-bottom: 10px;
}
</style>

<style>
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

.translate-popover .popover-content .popover-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding-top: 4px;
}

.translate-popover .popover-content .popover-footer .label {
  font-size: 14px;
  color: #333;
  font-weight: 500;
}

.translate-popover .popover-content .popover-footer .value {
  font-size: 13px;
  color: #999;
}
.custom-refresh-btn {
  font-size: 18px; /* 直接控制图标大小 */
  padding: 8px;    /* 通过内边距控制按钮整体大小 */
}
.footer-tools.is-loading {
  animation: rotating 2s linear infinite;
}
.plugin-refresh {
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  width: 32px;  /* 根据你的布局调整宽高 */
  height: 32px;
  border-radius: 4px;
  transition: background-color 0.2s ease;
}

/* 鼠标悬停变色 */
.plugin-refresh:hover {
  background-color: rgba(0, 0, 0, 0.05); 
}

/* 图标大小与颜色控制 */
.refresh-icon {
  width: 16px;
  height: 16px;
  color: #666; /* 图标颜色，默认跟随文本或自定义 */
  transition: transform 0.3s ease;
}

/* 鼠标悬停时图标微动感 */
.plugin-refresh:hover .refresh-icon {
  transform: rotate(30deg);
}
@keyframes rotating {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}
</style>