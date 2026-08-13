## [6.1.2] (2026-08-11)
### fix
* Chat: 修复单聊场景下已读回执导致引用消息不存在的问题

## [6.1.1] (2026-07-31)
### fix
* Chat: 修复联系人列表的一些问题。

## [6.1.0] (2026-07-29)
### feat
* Chat: 复制并移动 Chat 相关组件到 @tencentcloud/chat-uikit-vue3 库

## [6.0.5] (2026-07-24)
### feat
* MessageInput 组件支持离线推送参数回调
* MessageList 组件支持 showSelfAvatar 属性

### fix
* 优化了一些组件在桌面端、移动端浏览器中的表现

## [6.0.4] (2026-07-20)
### feat
* 支持会话内未读数计数
* ConversationList 组件支持 enableLocalSearch 属性

### fix
* 修复了已读回执的一些逻辑问题
* 修复了搜索组件的表现问题

## [6.0.3] (2026-06-24)
### feat
* 组件 H5 化适配: 会话列表、联系人、会话头部、消息列表、消息输入、会话设置、搜索。

## [6.0.2] (2026-06-12)
### feat
* 新增 `messageAvatar` 属性到 `Message` 组件，支持自定义消息头像。
* 支持会话草稿功能。
* 支持对方正在输入功能。

## [6.0.1] (2026-06-11)
### feat
* 将非核心包从 tuikit-atomicx-vue3 移动到 chat-uikit-vue3，例如 ContactList、ConversationList 等。

## [6.0.0] (2026-05-28)
### feat
* 切换数据源从 chat-engine-lite 到 atomicxcore/core
* 升级 lite-chat 到 1.6.15
* sdk 原生支持消息引用功能

## [5.5.1] (2026-03-11)
### feat
* 对基础库的依赖调整为 peerDependencies。


## [5.5.0] (2026-03-10)

### feat

* 升级 engine、sdk、core 到 lite 版本

## [4.5.5] (2026-03-06)

### feat

* 优化会话设置组件的 UI 表现

## [4.5.4] (2026-02-25)

### feat

* 支持离线推送参数
* 支持自定义消息的快捷自定义


## [4.5.2] (2025-12-22)

### fix

* 修复一些存在的问题。

## [4.5.1] (2025-12-16)

### feature

* 新增 ImagePreview 组件，支持在模态框中查看图片的缩放和拖拽功能
* 在文本编辑器中新增 @ 提及功能

### refactor

* 重构编辑器核心代码，优化扩展管理和内容转换
* 优化 MessageInputState 中的输入处理逻辑，改善消息处理流程

## [3.4.5] (2025-12-02)

### enhancement (2025-12-08)

* 重构 getLatestMessagePreview 以改进消息预览逻辑，包括处理群组提示和操作类型
* 更新 QuotedMessagePreview，为引用消息应用表情符号转换
* 调整 MessageList，根据会话类型更好地管理消息分块和消息元数据可见性
* 引入消息昵称并调整布局以更好地对齐
* 改进消息类型和操作消息的国际化支持

### feature

- MessageInput: 新增最大长度支持

### fix

- 修复语言切换功能：移除 LanguageProvider 初始化期间的重复 setLanguage 调用，优化 i18n 翻译函数的响应式更新逻辑
- 修复发送视频消息时的大小抖动问题
- 改进国际化资源：为 UserPicker 添加中英文翻译文本
- 优化通话相关工具函数的代码格式

## [3.4.4] (2025-11-21)

### fix

- 修复音频消息 UI 问题
- 修复通话消息撤回时缺少对端 userID 的问题

## [3.4.2] (2025-09-30)

### feature

- 支持 CallKit
- 支持 ChatHeader 中的插槽
- 在 MessageInput headerToolbar 插槽中新增 AudioCallPicker/VideoCallPicker

## [3.3.0] (2025-08-28)

### feature

- @tencentcloud/chat-uikit-vue3 首次发布
- 兼容 Vue 3 的聊天 UI 组件
- 集成腾讯云 Chat SDK
- 支持实时消息功能
- 基础聊天界面组件包括：
  - ConversationList（会话列表）
  - Chat（聊天）
  - ChatHeader（聊天头部）
  - MessageList（消息列表）
  - MessageInput（消息输入）
  - ContactList（联系人列表）
  - ContactInfo（联系人信息）
  - ChatSetting（聊天设置）
  - Search（搜索）
- TypeScript 支持
- Vite 构建系统
- ESLint 代码质量配置
- 响应式设计支持
