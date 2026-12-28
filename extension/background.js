// 비즈플레이는 도구 모음이 없는 새 창으로 열리므로, 별도 탭에서 열린 비즈플레이 창을 모두 읽는다.
chrome.action.onClicked.addListener(() => chrome.tabs.create({ url: 'extension/panel.html' }));
