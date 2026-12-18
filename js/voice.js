// Web Speech API 封装。识别不可用时只禁用嘴，打字入口仍然走同一套解析。
// 注意：Chrome/Safari 的语音识别由浏览器厂商的在线服务完成，
// 这里只把识别出的文字接住 —— 照片和日历数据始终留在本地。

export function getRecognitionCtor() {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

export function isSpeechSupported() {
  return Boolean(getRecognitionCtor());
}

export function speechErrorMessage(code) {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return '麦克风权限被拒绝了。在浏览器地址栏的站点设置里允许麦克风，或者直接打字。';
    case 'audio-capture':
      return '没有找到可用的麦克风，插一个麦克风或者直接打字。';
    case 'no-speech':
      return '没听到声音，再说一次，或者直接打字。';
    case 'network':
      return '语音识别需要联网（由浏览器厂商提供服务），网络不稳时可以打字。';
    case 'aborted':
      return '语音识别被中断了。';
    case 'language-not-supported':
      return '这个浏览器不支持中文语音识别，直接打字吧。';
    default:
      return '语音识别没成功，再说一次，或者直接打字。';
  }
}

export class VoiceInput {
  constructor({ lang = 'zh-CN', onInterim, onFinal, onEnd, onError, onState } = {}) {
    this.lang = lang;
    this.onInterim = onInterim || (() => {});
    this.onFinal = onFinal || (() => {});
    this.onEnd = onEnd || (() => {});
    this.onError = onError || (() => {});
    this.onState = onState || (() => {});
    this.recognition = null;
    this.listening = false;
    this.transcript = '';
    this.interim = '';
    this.errorCode = null;
  }

  get supported() {
    return Boolean(getRecognitionCtor());
  }

  start() {
    if (this.listening) return true;
    const Ctor = getRecognitionCtor();
    if (!Ctor) {
      this.onError('unsupported');
      return false;
    }
    this.transcript = '';
    this.interim = '';
    this.errorCode = null;

    const recognition = new Ctor();
    this.recognition = recognition;
    recognition.lang = this.lang;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      this.listening = true;
      this.onState(true);
    };
    recognition.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const text = result[0] ? result[0].transcript : '';
        if (result.isFinal) this.transcript += text;
        else interim += text;
      }
      this.interim = interim;
      this.onInterim((this.transcript + interim).trim());
    };
    recognition.onerror = (event) => {
      this.errorCode = event.error || 'unknown';
      this.onError(this.errorCode);
    };
    recognition.onend = () => {
      this.listening = false;
      this.onState(false);
      this.onEnd({
        transcript: (this.transcript + this.interim).trim(),
        error: this.errorCode
      });
    };

    try {
      recognition.start();
      return true;
    } catch (err) {
      this.onError('start-failed');
      return false;
    }
  }

  stop() {
    if (this.recognition && this.listening) {
      try { this.recognition.stop(); } catch { /* ignore */ }
    }
  }

  abort() {
    if (this.recognition) {
      try { this.recognition.abort(); } catch { /* ignore */ }
    }
    this.listening = false;
    this.onState(false);
  }
}
