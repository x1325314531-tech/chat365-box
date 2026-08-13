## [6.1.2] (2026-08-11)
### fix
* Chat: Fix the issue where the reference message does not exist due to the read acknowledgment in the single chat scenario

## [6.1.1] (2026-07-31)
### fix
* Chat: Fix some issues of contact list.

## [6.1.0] (2026-07-29)
### feat
* Chat: Copy and move Chat related components to @tencentcloud/chat-uikit-vue3 library

## [6.0.5] (2026-07-24)
### feat
* MessageInput support offline push parameter callback
* MessageList support showSelfAvatar property

### fix
* Improve the performance of some components in desktop and mobile browsers.

## [6.0.4] (2026-07-20)
### feat
* Support unread count in conversation.
* ConversationList component supports enableLocalSearch property.

### fix
* Fix the problem of message read receipt display when the message is not read.
* Fix the problem of search component performance.

## [6.0.3] (2026-06-24)
### feat
* Chat: H5 adaptation for chat components: ConversationList, ContactList, ChatHeader, MessageList, MessageInput, ChatSetting, Search.

## [6.0.2] (2026-06-12)
### feat
* Chat: Add `messageAvatar` property to `Message` component, support custom message avatar.
* Chat: Support conversation draft feature.
* Chat: Support "peer typing" feature.

## [6.0.1] (2026-06-11)
### feat
* move none core package from tuikit-atomicx-vue3 to chat-uikit-vue3, e.g. ContactList, ConversationList, etc.

## [6.0.0] (2026-05-28)
### feat
* break change for switch data source from chat-engine-lite to atomicxcore/core
* upgrade lite-chat to 1.6.15
* sdk native support message quoting feature

## [5.5.1] (2026-03-11)
### feat
* Adjust the dependency on the base library to peerDependencies.


## [5.5.0] (2026-03-10)

### feat

* upgrade engine、sdk、core to lite version

## [4.5.5] (2026-03-06)

### feat

* improve chat setting component UI performance

## [4.5.4] (2026-02-25)

### feat

* support offline push parameters
* support custom message quick custom

## [4.5.2] (2025-12-22)

### fix

* fix some exist problems.

## [4.5.1] (2025-12-16)

### feat
* Add ImagePreview component with zoom and drag functionality for viewing images in modal
* Add @ mention feature in text editor

### refactor
* Refactor editor core code to optimize extension management and content conversion
* Optimize input handling logic in MessageInputState to improve message processing flow

## [3.4.5] (2025-12-02)

### enhancement (2025-12-08)

* Refactor getLatestMessagePreview to improve message preview logic, including handling of group tips and operation types
* Update QuotedMessagePreview to apply emoji conversion for quoted messages
* Adjust MessageList to better manage message chunking and message metadata visibility based on conversation type
* Introduce message nicknames and adjust layout for better alignment
* Improve internationalization support for message types and operation messages

### feat
- MessageInput: Added maximum length support

### fix
- Fixed language switching functionality: Removed duplicate setLanguage calls during LanguageProvider initialization, optimized reactive update logic for i18n translation function
- Fixed video message size jitter issue during sending
- Improved internationalization resources: Added Chinese and English translation texts for UserPicker
- Optimized code formatting for call-related utility functions

## [3.4.4] (2025-11-21)

### fix
- fix audio message ui problem
- fix call message recall without peer userID

## [3.4.2] (2025-09-30)

### feat
- support CallKit
- support slot in ChatHeader
- new AudioCallPicker/VideoCallPicker in MessageInput headerToolbar slot

## [3.3.0] (2025-08-28)

### feat
- Initial release of @tencentcloud/chat-uikit-vue3
- Vue 3 compatible chat UI components
- Integration with Tencent Cloud Chat SDK
- Support for real-time messaging features
- Basic chat interface components including:
  - ConversationList
  - Chat
  - ChatHeader
  - MessageList
  - MessageInput
  - ContactList
  - ContactInfo
  - ChatSetting
  - Search
- TypeScript support
- Vite build system
- ESLint configuration for code quality
- Responsive design support
