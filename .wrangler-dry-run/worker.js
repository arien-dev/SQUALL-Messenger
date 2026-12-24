var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// node_modules/hash-wasm/dist/index.esm.js
function __awaiter(thisArg, _arguments, P, generator) {
  function adopt(value) {
    return value instanceof P ? value : new P(function(resolve) {
      resolve(value);
    });
  }
  __name(adopt, "adopt");
  return new (P || (P = Promise))(function(resolve, reject) {
    function fulfilled(value) {
      try {
        step(generator.next(value));
      } catch (e) {
        reject(e);
      }
    }
    __name(fulfilled, "fulfilled");
    function rejected(value) {
      try {
        step(generator["throw"](value));
      } catch (e) {
        reject(e);
      }
    }
    __name(rejected, "rejected");
    function step(result) {
      result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected);
    }
    __name(step, "step");
    step((generator = generator.apply(thisArg, _arguments || [])).next());
  });
}
__name(__awaiter, "__awaiter");
var Mutex = class {
  static {
    __name(this, "Mutex");
  }
  constructor() {
    this.mutex = Promise.resolve();
  }
  lock() {
    let begin = /* @__PURE__ */ __name(() => {
    }, "begin");
    this.mutex = this.mutex.then(() => new Promise(begin));
    return new Promise((res) => {
      begin = res;
    });
  }
  dispatch(fn) {
    return __awaiter(this, void 0, void 0, function* () {
      const unlock = yield this.lock();
      try {
        return yield Promise.resolve(fn());
      } finally {
        unlock();
      }
    });
  }
};
var _a;
function getGlobal() {
  if (typeof globalThis !== "undefined")
    return globalThis;
  if (typeof self !== "undefined")
    return self;
  if (typeof window !== "undefined")
    return window;
  return global;
}
__name(getGlobal, "getGlobal");
var globalObject = getGlobal();
var nodeBuffer = (_a = globalObject.Buffer) !== null && _a !== void 0 ? _a : null;
var textEncoder = globalObject.TextEncoder ? new globalObject.TextEncoder() : null;
function hexCharCodesToInt(a, b) {
  return (a & 15) + (a >> 6 | a >> 3 & 8) << 4 | (b & 15) + (b >> 6 | b >> 3 & 8);
}
__name(hexCharCodesToInt, "hexCharCodesToInt");
function writeHexToUInt8(buf, str) {
  const size = str.length >> 1;
  for (let i = 0; i < size; i++) {
    const index = i << 1;
    buf[i] = hexCharCodesToInt(str.charCodeAt(index), str.charCodeAt(index + 1));
  }
}
__name(writeHexToUInt8, "writeHexToUInt8");
function hexStringEqualsUInt8(str, buf) {
  if (str.length !== buf.length * 2) {
    return false;
  }
  for (let i = 0; i < buf.length; i++) {
    const strIndex = i << 1;
    if (buf[i] !== hexCharCodesToInt(str.charCodeAt(strIndex), str.charCodeAt(strIndex + 1))) {
      return false;
    }
  }
  return true;
}
__name(hexStringEqualsUInt8, "hexStringEqualsUInt8");
var alpha = "a".charCodeAt(0) - 10;
var digit = "0".charCodeAt(0);
function getDigestHex(tmpBuffer, input, hashLength) {
  let p = 0;
  for (let i = 0; i < hashLength; i++) {
    let nibble = input[i] >>> 4;
    tmpBuffer[p++] = nibble > 9 ? nibble + alpha : nibble + digit;
    nibble = input[i] & 15;
    tmpBuffer[p++] = nibble > 9 ? nibble + alpha : nibble + digit;
  }
  return String.fromCharCode.apply(null, tmpBuffer);
}
__name(getDigestHex, "getDigestHex");
var getUInt8Buffer = nodeBuffer !== null ? (data) => {
  if (typeof data === "string") {
    const buf = nodeBuffer.from(data, "utf8");
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.length);
  }
  if (nodeBuffer.isBuffer(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.length);
  }
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  throw new Error("Invalid data type!");
} : (data) => {
  if (typeof data === "string") {
    return textEncoder.encode(data);
  }
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  throw new Error("Invalid data type!");
};
var base64Chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
var base64Lookup = new Uint8Array(256);
for (let i = 0; i < base64Chars.length; i++) {
  base64Lookup[base64Chars.charCodeAt(i)] = i;
}
function encodeBase64(data, pad = true) {
  const len = data.length;
  const extraBytes = len % 3;
  const parts = [];
  const len2 = len - extraBytes;
  for (let i = 0; i < len2; i += 3) {
    const tmp = (data[i] << 16 & 16711680) + (data[i + 1] << 8 & 65280) + (data[i + 2] & 255);
    const triplet = base64Chars.charAt(tmp >> 18 & 63) + base64Chars.charAt(tmp >> 12 & 63) + base64Chars.charAt(tmp >> 6 & 63) + base64Chars.charAt(tmp & 63);
    parts.push(triplet);
  }
  if (extraBytes === 1) {
    const tmp = data[len - 1];
    const a = base64Chars.charAt(tmp >> 2);
    const b = base64Chars.charAt(tmp << 4 & 63);
    parts.push(`${a}${b}`);
    if (pad) {
      parts.push("==");
    }
  } else if (extraBytes === 2) {
    const tmp = (data[len - 2] << 8) + data[len - 1];
    const a = base64Chars.charAt(tmp >> 10);
    const b = base64Chars.charAt(tmp >> 4 & 63);
    const c = base64Chars.charAt(tmp << 2 & 63);
    parts.push(`${a}${b}${c}`);
    if (pad) {
      parts.push("=");
    }
  }
  return parts.join("");
}
__name(encodeBase64, "encodeBase64");
function getDecodeBase64Length(data) {
  let bufferLength = Math.floor(data.length * 0.75);
  const len = data.length;
  if (data[len - 1] === "=") {
    bufferLength -= 1;
    if (data[len - 2] === "=") {
      bufferLength -= 1;
    }
  }
  return bufferLength;
}
__name(getDecodeBase64Length, "getDecodeBase64Length");
function decodeBase64(data) {
  const bufferLength = getDecodeBase64Length(data);
  const len = data.length;
  const bytes = new Uint8Array(bufferLength);
  let p = 0;
  for (let i = 0; i < len; i += 4) {
    const encoded1 = base64Lookup[data.charCodeAt(i)];
    const encoded2 = base64Lookup[data.charCodeAt(i + 1)];
    const encoded3 = base64Lookup[data.charCodeAt(i + 2)];
    const encoded4 = base64Lookup[data.charCodeAt(i + 3)];
    bytes[p] = encoded1 << 2 | encoded2 >> 4;
    p += 1;
    bytes[p] = (encoded2 & 15) << 4 | encoded3 >> 2;
    p += 1;
    bytes[p] = (encoded3 & 3) << 6 | encoded4 & 63;
    p += 1;
  }
  return bytes;
}
__name(decodeBase64, "decodeBase64");
var MAX_HEAP = 16 * 1024;
var WASM_FUNC_HASH_LENGTH = 4;
var wasmMutex = new Mutex();
var wasmModuleCache = /* @__PURE__ */ new Map();
function WASMInterface(binary, hashLength) {
  return __awaiter(this, void 0, void 0, function* () {
    let wasmInstance = null;
    let memoryView = null;
    let initialized = false;
    if (typeof WebAssembly === "undefined") {
      throw new Error("WebAssembly is not supported in this environment!");
    }
    const writeMemory = /* @__PURE__ */ __name((data, offset = 0) => {
      memoryView.set(data, offset);
    }, "writeMemory");
    const getMemory = /* @__PURE__ */ __name(() => memoryView, "getMemory");
    const getExports = /* @__PURE__ */ __name(() => wasmInstance.exports, "getExports");
    const setMemorySize = /* @__PURE__ */ __name((totalSize) => {
      wasmInstance.exports.Hash_SetMemorySize(totalSize);
      const arrayOffset = wasmInstance.exports.Hash_GetBuffer();
      const memoryBuffer = wasmInstance.exports.memory.buffer;
      memoryView = new Uint8Array(memoryBuffer, arrayOffset, totalSize);
    }, "setMemorySize");
    const getStateSize = /* @__PURE__ */ __name(() => {
      const view = new DataView(wasmInstance.exports.memory.buffer);
      const stateSize = view.getUint32(wasmInstance.exports.STATE_SIZE, true);
      return stateSize;
    }, "getStateSize");
    const loadWASMPromise = wasmMutex.dispatch(() => __awaiter(this, void 0, void 0, function* () {
      if (!wasmModuleCache.has(binary.name)) {
        const asm = decodeBase64(binary.data);
        const promise = WebAssembly.compile(asm);
        wasmModuleCache.set(binary.name, promise);
      }
      const module = yield wasmModuleCache.get(binary.name);
      wasmInstance = yield WebAssembly.instantiate(module, {
        // env: {
        //   emscripten_memcpy_big: (dest, src, num) => {
        //     const memoryBuffer = wasmInstance.exports.memory.buffer;
        //     const memView = new Uint8Array(memoryBuffer, 0);
        //     memView.set(memView.subarray(src, src + num), dest);
        //   },
        //   print_memory: (offset, len) => {
        //     const memoryBuffer = wasmInstance.exports.memory.buffer;
        //     const memView = new Uint8Array(memoryBuffer, 0);
        //     console.log('print_int32', memView.subarray(offset, offset + len));
        //   },
        // },
      });
    }));
    const setupInterface = /* @__PURE__ */ __name(() => __awaiter(this, void 0, void 0, function* () {
      if (!wasmInstance) {
        yield loadWASMPromise;
      }
      const arrayOffset = wasmInstance.exports.Hash_GetBuffer();
      const memoryBuffer = wasmInstance.exports.memory.buffer;
      memoryView = new Uint8Array(memoryBuffer, arrayOffset, MAX_HEAP);
    }), "setupInterface");
    const init = /* @__PURE__ */ __name((bits = null) => {
      initialized = true;
      wasmInstance.exports.Hash_Init(bits);
    }, "init");
    const updateUInt8Array = /* @__PURE__ */ __name((data) => {
      let read = 0;
      while (read < data.length) {
        const chunk = data.subarray(read, read + MAX_HEAP);
        read += chunk.length;
        memoryView.set(chunk);
        wasmInstance.exports.Hash_Update(chunk.length);
      }
    }, "updateUInt8Array");
    const update = /* @__PURE__ */ __name((data) => {
      if (!initialized) {
        throw new Error("update() called before init()");
      }
      const Uint8Buffer = getUInt8Buffer(data);
      updateUInt8Array(Uint8Buffer);
    }, "update");
    const digestChars = new Uint8Array(hashLength * 2);
    const digest = /* @__PURE__ */ __name((outputType, padding = null) => {
      if (!initialized) {
        throw new Error("digest() called before init()");
      }
      initialized = false;
      wasmInstance.exports.Hash_Final(padding);
      if (outputType === "binary") {
        return memoryView.slice(0, hashLength);
      }
      return getDigestHex(digestChars, memoryView, hashLength);
    }, "digest");
    const save = /* @__PURE__ */ __name(() => {
      if (!initialized) {
        throw new Error("save() can only be called after init() and before digest()");
      }
      const stateOffset = wasmInstance.exports.Hash_GetState();
      const stateLength = getStateSize();
      const memoryBuffer = wasmInstance.exports.memory.buffer;
      const internalState = new Uint8Array(memoryBuffer, stateOffset, stateLength);
      const prefixedState = new Uint8Array(WASM_FUNC_HASH_LENGTH + stateLength);
      writeHexToUInt8(prefixedState, binary.hash);
      prefixedState.set(internalState, WASM_FUNC_HASH_LENGTH);
      return prefixedState;
    }, "save");
    const load = /* @__PURE__ */ __name((state) => {
      if (!(state instanceof Uint8Array)) {
        throw new Error("load() expects an Uint8Array generated by save()");
      }
      const stateOffset = wasmInstance.exports.Hash_GetState();
      const stateLength = getStateSize();
      const overallLength = WASM_FUNC_HASH_LENGTH + stateLength;
      const memoryBuffer = wasmInstance.exports.memory.buffer;
      if (state.length !== overallLength) {
        throw new Error(`Bad state length (expected ${overallLength} bytes, got ${state.length})`);
      }
      if (!hexStringEqualsUInt8(binary.hash, state.subarray(0, WASM_FUNC_HASH_LENGTH))) {
        throw new Error("This state was written by an incompatible hash implementation");
      }
      const internalState = state.subarray(WASM_FUNC_HASH_LENGTH);
      new Uint8Array(memoryBuffer, stateOffset, stateLength).set(internalState);
      initialized = true;
    }, "load");
    const isDataShort = /* @__PURE__ */ __name((data) => {
      if (typeof data === "string") {
        return data.length < MAX_HEAP / 4;
      }
      return data.byteLength < MAX_HEAP;
    }, "isDataShort");
    let canSimplify = isDataShort;
    switch (binary.name) {
      case "argon2":
      case "scrypt":
        canSimplify = /* @__PURE__ */ __name(() => true, "canSimplify");
        break;
      case "blake2b":
      case "blake2s":
        canSimplify = /* @__PURE__ */ __name((data, initParam) => initParam <= 512 && isDataShort(data), "canSimplify");
        break;
      case "blake3":
        canSimplify = /* @__PURE__ */ __name((data, initParam) => initParam === 0 && isDataShort(data), "canSimplify");
        break;
      case "xxhash64":
      // cannot simplify
      case "xxhash3":
      case "xxhash128":
      case "crc64":
        canSimplify = /* @__PURE__ */ __name(() => false, "canSimplify");
        break;
    }
    const calculate = /* @__PURE__ */ __name((data, initParam = null, digestParam = null) => {
      if (!canSimplify(data, initParam)) {
        init(initParam);
        update(data);
        return digest("hex", digestParam);
      }
      const buffer = getUInt8Buffer(data);
      memoryView.set(buffer);
      wasmInstance.exports.Hash_Calculate(buffer.length, initParam, digestParam);
      return getDigestHex(digestChars, memoryView, hashLength);
    }, "calculate");
    yield setupInterface();
    return {
      getMemory,
      writeMemory,
      getExports,
      setMemorySize,
      init,
      update,
      digest,
      save,
      load,
      calculate,
      hashLength
    };
  });
}
__name(WASMInterface, "WASMInterface");
var mutex$l = new Mutex();
var name$k = "argon2";
var data$k = "AGFzbQEAAAABKQVgAX8Bf2AAAX9gEH9/f39/f39/f39/f39/f38AYAR/f39/AGACf38AAwYFAAECAwQFBgEBAoCAAgYIAX8BQZCoBAsHQQQGbWVtb3J5AgASSGFzaF9TZXRNZW1vcnlTaXplAAAOSGFzaF9HZXRCdWZmZXIAAQ5IYXNoX0NhbGN1bGF0ZQAECvEyBVgBAn9BACEBAkAgAEEAKAKICCICRg0AAkAgACACayIAQRB2IABBgIB8cSAASWoiAEAAQX9HDQBB/wHADwtBACEBQQBBACkDiAggAEEQdK18NwOICAsgAcALcAECfwJAQQAoAoAIIgANAEEAPwBBEHQiADYCgAhBACgCiAgiAUGAgCBGDQACQEGAgCAgAWsiAEEQdiAAQYCAfHEgAElqIgBAAEF/Rw0AQQAPC0EAQQApA4gIIABBEHStfDcDiAhBACgCgAghAAsgAAvcDgECfiAAIAQpAwAiECAAKQMAIhF8IBFCAYZC/v///x+DIBBC/////w+DfnwiEDcDACAMIBAgDCkDAIVCIIkiEDcDACAIIBAgCCkDACIRfCARQgGGQv7///8fgyAQQv////8Pg358IhA3AwAgBCAQIAQpAwCFQiiJIhA3AwAgACAQIAApAwAiEXwgEEL/////D4MgEUIBhkL+////H4N+fCIQNwMAIAwgECAMKQMAhUIwiSIQNwMAIAggECAIKQMAIhF8IBBC/////w+DIBFCAYZC/v///x+DfnwiEDcDACAEIBAgBCkDAIVCAYk3AwAgASAFKQMAIhAgASkDACIRfCARQgGGQv7///8fgyAQQv////8Pg358IhA3AwAgDSAQIA0pAwCFQiCJIhA3AwAgCSAQIAkpAwAiEXwgEUIBhkL+////H4MgEEL/////D4N+fCIQNwMAIAUgECAFKQMAhUIoiSIQNwMAIAEgECABKQMAIhF8IBBC/////w+DIBFCAYZC/v///x+DfnwiEDcDACANIBAgDSkDAIVCMIkiEDcDACAJIBAgCSkDACIRfCAQQv////8PgyARQgGGQv7///8fg358IhA3AwAgBSAQIAUpAwCFQgGJNwMAIAIgBikDACIQIAIpAwAiEXwgEUIBhkL+////H4MgEEL/////D4N+fCIQNwMAIA4gECAOKQMAhUIgiSIQNwMAIAogECAKKQMAIhF8IBFCAYZC/v///x+DIBBC/////w+DfnwiEDcDACAGIBAgBikDAIVCKIkiEDcDACACIBAgAikDACIRfCAQQv////8PgyARQgGGQv7///8fg358IhA3AwAgDiAQIA4pAwCFQjCJIhA3AwAgCiAQIAopAwAiEXwgEEL/////D4MgEUIBhkL+////H4N+fCIQNwMAIAYgECAGKQMAhUIBiTcDACADIAcpAwAiECADKQMAIhF8IBFCAYZC/v///x+DIBBC/////w+DfnwiEDcDACAPIBAgDykDAIVCIIkiEDcDACALIBAgCykDACIRfCARQgGGQv7///8fgyAQQv////8Pg358IhA3AwAgByAQIAcpAwCFQiiJIhA3AwAgAyAQIAMpAwAiEXwgEEL/////D4MgEUIBhkL+////H4N+fCIQNwMAIA8gECAPKQMAhUIwiSIQNwMAIAsgECALKQMAIhF8IBBC/////w+DIBFCAYZC/v///x+DfnwiEDcDACAHIBAgBykDAIVCAYk3AwAgACAFKQMAIhAgACkDACIRfCARQgGGQv7///8fgyAQQv////8Pg358IhA3AwAgDyAQIA8pAwCFQiCJIhA3AwAgCiAQIAopAwAiEXwgEUIBhkL+////H4MgEEL/////D4N+fCIQNwMAIAUgECAFKQMAhUIoiSIQNwMAIAAgECAAKQMAIhF8IBBC/////w+DIBFCAYZC/v///x+DfnwiEDcDACAPIBAgDykDAIVCMIkiEDcDACAKIBAgCikDACIRfCAQQv////8PgyARQgGGQv7///8fg358IhA3AwAgBSAQIAUpAwCFQgGJNwMAIAEgBikDACIQIAEpAwAiEXwgEUIBhkL+////H4MgEEL/////D4N+fCIQNwMAIAwgECAMKQMAhUIgiSIQNwMAIAsgECALKQMAIhF8IBFCAYZC/v///x+DIBBC/////w+DfnwiEDcDACAGIBAgBikDAIVCKIkiEDcDACABIBAgASkDACIRfCAQQv////8PgyARQgGGQv7///8fg358IhA3AwAgDCAQIAwpAwCFQjCJIhA3AwAgCyAQIAspAwAiEXwgEEL/////D4MgEUIBhkL+////H4N+fCIQNwMAIAYgECAGKQMAhUIBiTcDACACIAcpAwAiECACKQMAIhF8IBFCAYZC/v///x+DIBBC/////w+DfnwiEDcDACANIBAgDSkDAIVCIIkiEDcDACAIIBAgCCkDACIRfCARQgGGQv7///8fgyAQQv////8Pg358IhA3AwAgByAQIAcpAwCFQiiJIhA3AwAgAiAQIAIpAwAiEXwgEEL/////D4MgEUIBhkL+////H4N+fCIQNwMAIA0gECANKQMAhUIwiSIQNwMAIAggECAIKQMAIhF8IBBC/////w+DIBFCAYZC/v///x+DfnwiEDcDACAHIBAgBykDAIVCAYk3AwAgAyAEKQMAIhAgAykDACIRfCARQgGGQv7///8fgyAQQv////8Pg358IhA3AwAgDiAQIA4pAwCFQiCJIhA3AwAgCSAQIAkpAwAiEXwgEUIBhkL+////H4MgEEL/////D4N+fCIQNwMAIAQgECAEKQMAhUIoiSIQNwMAIAMgECADKQMAIhF8IBBC/////w+DIBFCAYZC/v///x+DfnwiEDcDACAOIBAgDikDAIVCMIkiEDcDACAJIBAgCSkDACIRfCAQQv////8PgyARQgGGQv7///8fg358IhA3AwAgBCAQIAQpAwCFQgGJNwMAC98aAQN/QQAhBEEAIAIpAwAgASkDAIU3A5AIQQAgAikDCCABKQMIhTcDmAhBACACKQMQIAEpAxCFNwOgCEEAIAIpAxggASkDGIU3A6gIQQAgAikDICABKQMghTcDsAhBACACKQMoIAEpAyiFNwO4CEEAIAIpAzAgASkDMIU3A8AIQQAgAikDOCABKQM4hTcDyAhBACACKQNAIAEpA0CFNwPQCEEAIAIpA0ggASkDSIU3A9gIQQAgAikDUCABKQNQhTcD4AhBACACKQNYIAEpA1iFNwPoCEEAIAIpA2AgASkDYIU3A/AIQQAgAikDaCABKQNohTcD+AhBACACKQNwIAEpA3CFNwOACUEAIAIpA3ggASkDeIU3A4gJQQAgAikDgAEgASkDgAGFNwOQCUEAIAIpA4gBIAEpA4gBhTcDmAlBACACKQOQASABKQOQAYU3A6AJQQAgAikDmAEgASkDmAGFNwOoCUEAIAIpA6ABIAEpA6ABhTcDsAlBACACKQOoASABKQOoAYU3A7gJQQAgAikDsAEgASkDsAGFNwPACUEAIAIpA7gBIAEpA7gBhTcDyAlBACACKQPAASABKQPAAYU3A9AJQQAgAikDyAEgASkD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";
var hash$k = "e4cdc523";
var wasmJson$k = {
  name: name$k,
  data: data$k,
  hash: hash$k
};
var name$j = "blake2b";
var data$j = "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";
var hash$j = "c6f286e6";
var wasmJson$j = {
  name: name$j,
  data: data$j,
  hash: hash$j
};
var mutex$k = new Mutex();
function validateBits$4(bits) {
  if (!Number.isInteger(bits) || bits < 8 || bits > 512 || bits % 8 !== 0) {
    return new Error("Invalid variant! Valid values: 8, 16, ..., 512");
  }
  return null;
}
__name(validateBits$4, "validateBits$4");
function getInitParam$1(outputBits, keyBits) {
  return outputBits | keyBits << 16;
}
__name(getInitParam$1, "getInitParam$1");
function createBLAKE2b(bits = 512, key = null) {
  if (validateBits$4(bits)) {
    return Promise.reject(validateBits$4(bits));
  }
  let keyBuffer = null;
  let initParam = bits;
  if (key !== null) {
    keyBuffer = getUInt8Buffer(key);
    if (keyBuffer.length > 64) {
      return Promise.reject(new Error("Max key length is 64 bytes"));
    }
    initParam = getInitParam$1(bits, keyBuffer.length);
  }
  const outputSize = bits / 8;
  return WASMInterface(wasmJson$j, outputSize).then((wasm) => {
    if (initParam > 512) {
      wasm.writeMemory(keyBuffer);
    }
    wasm.init(initParam);
    const obj = {
      init: initParam > 512 ? () => {
        wasm.writeMemory(keyBuffer);
        wasm.init(initParam);
        return obj;
      } : () => {
        wasm.init(initParam);
        return obj;
      },
      update: /* @__PURE__ */ __name((data) => {
        wasm.update(data);
        return obj;
      }, "update"),
      // biome-ignore lint/suspicious/noExplicitAny: Conflict with IHasher type
      digest: /* @__PURE__ */ __name((outputType) => wasm.digest(outputType), "digest"),
      save: /* @__PURE__ */ __name(() => wasm.save(), "save"),
      load: /* @__PURE__ */ __name((data) => {
        wasm.load(data);
        return obj;
      }, "load"),
      blockSize: 128,
      digestSize: outputSize
    };
    return obj;
  });
}
__name(createBLAKE2b, "createBLAKE2b");
function encodeResult(salt, options, res) {
  const parameters = [
    `m=${options.memorySize}`,
    `t=${options.iterations}`,
    `p=${options.parallelism}`
  ].join(",");
  return `$argon2${options.hashType}$v=19$${parameters}$${encodeBase64(salt, false)}$${encodeBase64(res, false)}`;
}
__name(encodeResult, "encodeResult");
var uint32View = new DataView(new ArrayBuffer(4));
function int32LE(x) {
  uint32View.setInt32(0, x, true);
  return new Uint8Array(uint32View.buffer);
}
__name(int32LE, "int32LE");
function hashFunc(blake512, buf, len) {
  return __awaiter(this, void 0, void 0, function* () {
    if (len <= 64) {
      const blake = yield createBLAKE2b(len * 8);
      blake.update(int32LE(len));
      blake.update(buf);
      return blake.digest("binary");
    }
    const r = Math.ceil(len / 32) - 2;
    const ret = new Uint8Array(len);
    blake512.init();
    blake512.update(int32LE(len));
    blake512.update(buf);
    let vp = blake512.digest("binary");
    ret.set(vp.subarray(0, 32), 0);
    for (let i = 1; i < r; i++) {
      blake512.init();
      blake512.update(vp);
      vp = blake512.digest("binary");
      ret.set(vp.subarray(0, 32), i * 32);
    }
    const partialBytesNeeded = len - 32 * r;
    let blakeSmall;
    if (partialBytesNeeded === 64) {
      blakeSmall = blake512;
      blakeSmall.init();
    } else {
      blakeSmall = yield createBLAKE2b(partialBytesNeeded * 8);
    }
    blakeSmall.update(vp);
    vp = blakeSmall.digest("binary");
    ret.set(vp.subarray(0, partialBytesNeeded), r * 32);
    return ret;
  });
}
__name(hashFunc, "hashFunc");
function getHashType(type) {
  switch (type) {
    case "d":
      return 0;
    case "i":
      return 1;
    default:
      return 2;
  }
}
__name(getHashType, "getHashType");
function argon2Internal(options) {
  return __awaiter(this, void 0, void 0, function* () {
    var _a2;
    const { parallelism, iterations, hashLength } = options;
    const password = getUInt8Buffer(options.password);
    const salt = getUInt8Buffer(options.salt);
    const version = 19;
    const hashType = getHashType(options.hashType);
    const { memorySize } = options;
    const secret = getUInt8Buffer((_a2 = options.secret) !== null && _a2 !== void 0 ? _a2 : "");
    const [argon2Interface, blake512] = yield Promise.all([
      WASMInterface(wasmJson$k, 1024),
      createBLAKE2b(512)
    ]);
    argon2Interface.setMemorySize(memorySize * 1024 + 1024);
    const initVector = new Uint8Array(24);
    const initVectorView = new DataView(initVector.buffer);
    initVectorView.setInt32(0, parallelism, true);
    initVectorView.setInt32(4, hashLength, true);
    initVectorView.setInt32(8, memorySize, true);
    initVectorView.setInt32(12, iterations, true);
    initVectorView.setInt32(16, version, true);
    initVectorView.setInt32(20, hashType, true);
    argon2Interface.writeMemory(initVector, memorySize * 1024);
    blake512.init();
    blake512.update(initVector);
    blake512.update(int32LE(password.length));
    blake512.update(password);
    blake512.update(int32LE(salt.length));
    blake512.update(salt);
    blake512.update(int32LE(secret.length));
    blake512.update(secret);
    blake512.update(int32LE(0));
    const segments = Math.floor(memorySize / (parallelism * 4));
    const lanes = segments * 4;
    const param = new Uint8Array(72);
    const H0 = blake512.digest("binary");
    param.set(H0);
    for (let lane = 0; lane < parallelism; lane++) {
      param.set(int32LE(0), 64);
      param.set(int32LE(lane), 68);
      let position = lane * lanes;
      let chunk = yield hashFunc(blake512, param, 1024);
      argon2Interface.writeMemory(chunk, position * 1024);
      position += 1;
      param.set(int32LE(1), 64);
      chunk = yield hashFunc(blake512, param, 1024);
      argon2Interface.writeMemory(chunk, position * 1024);
    }
    const C = new Uint8Array(1024);
    writeHexToUInt8(C, argon2Interface.calculate(new Uint8Array([]), memorySize));
    const res = yield hashFunc(blake512, C, hashLength);
    if (options.outputType === "hex") {
      const digestChars = new Uint8Array(hashLength * 2);
      return getDigestHex(digestChars, res, hashLength);
    }
    if (options.outputType === "encoded") {
      return encodeResult(salt, options, res);
    }
    return res;
  });
}
__name(argon2Internal, "argon2Internal");
var validateOptions$3 = /* @__PURE__ */ __name((options) => {
  var _a2;
  if (!options || typeof options !== "object") {
    throw new Error("Invalid options parameter. It requires an object.");
  }
  if (!options.password) {
    throw new Error("Password must be specified");
  }
  options.password = getUInt8Buffer(options.password);
  if (options.password.length < 1) {
    throw new Error("Password must be specified");
  }
  if (!options.salt) {
    throw new Error("Salt must be specified");
  }
  options.salt = getUInt8Buffer(options.salt);
  if (options.salt.length < 8) {
    throw new Error("Salt should be at least 8 bytes long");
  }
  options.secret = getUInt8Buffer((_a2 = options.secret) !== null && _a2 !== void 0 ? _a2 : "");
  if (!Number.isInteger(options.iterations) || options.iterations < 1) {
    throw new Error("Iterations should be a positive number");
  }
  if (!Number.isInteger(options.parallelism) || options.parallelism < 1) {
    throw new Error("Parallelism should be a positive number");
  }
  if (!Number.isInteger(options.hashLength) || options.hashLength < 4) {
    throw new Error("Hash length should be at least 4 bytes.");
  }
  if (!Number.isInteger(options.memorySize)) {
    throw new Error("Memory size should be specified.");
  }
  if (options.memorySize < 8 * options.parallelism) {
    throw new Error("Memory size should be at least 8 * parallelism.");
  }
  if (options.outputType === void 0) {
    options.outputType = "hex";
  }
  if (!["hex", "binary", "encoded"].includes(options.outputType)) {
    throw new Error(`Insupported output type ${options.outputType}. Valid values: ['hex', 'binary', 'encoded']`);
  }
}, "validateOptions$3");
function argon2id(options) {
  return __awaiter(this, void 0, void 0, function* () {
    validateOptions$3(options);
    return argon2Internal(Object.assign(Object.assign({}, options), { hashType: "id" }));
  });
}
__name(argon2id, "argon2id");
var mutex$j = new Mutex();
var mutex$i = new Mutex();
var mutex$h = new Mutex();
var mutex$g = new Mutex();
var polyBuffer = new Uint8Array(8);
var mutex$f = new Mutex();
var mutex$e = new Mutex();
var mutex$d = new Mutex();
var mutex$c = new Mutex();
var mutex$b = new Mutex();
var mutex$a = new Mutex();
var mutex$9 = new Mutex();
var mutex$8 = new Mutex();
var mutex$7 = new Mutex();
var mutex$6 = new Mutex();
var mutex$5 = new Mutex();
var seedBuffer$2 = new Uint8Array(8);
var mutex$4 = new Mutex();
var seedBuffer$1 = new Uint8Array(8);
var mutex$3 = new Mutex();
var seedBuffer = new Uint8Array(8);
var mutex$2 = new Mutex();
var mutex$1 = new Mutex();
var mutex = new Mutex();

// src/lib.js
var CORS_HEADERS = {
  "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization"
};
function corsHeadersForRequest(request, env) {
  const origin = request.headers.get("Origin");
  if (!origin) return {};
  const allowedRaw = env.ALLOWED_ORIGINS || "";
  const defaults = [new URL(request.url).origin, "https://squall.arien-dev.de", "https://localhost", "capacitor://localhost", "http://localhost"];
  const allowed = /* @__PURE__ */ new Set([...defaults, ...String(allowedRaw).split(",").map((s) => s.trim()).filter(Boolean)]);
  if (!allowed.has(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Credentials": "true",
    Vary: "Origin"
  };
}
__name(corsHeadersForRequest, "corsHeadersForRequest");
function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...CORS_HEADERS,
      ...extraHeaders
    }
  });
}
__name(jsonResponse, "jsonResponse");
function errorResponse(error, status = 400, extra = {}) {
  return jsonResponse({ error, ...extra }, status);
}
__name(errorResponse, "errorResponse");
function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}
__name(httpError, "httpError");
async function readJsonBody(request, maxBytes = 1024 * 1024) {
  try {
    const cl = request.headers.get("content-length");
    if (cl && Number(cl) > maxBytes) throw httpError(413, "Anfrage ist zu gro\xDF.");
    const text = await request.text();
    if (text.length > maxBytes) throw httpError(413, "Anfrage ist zu gro\xDF.");
    if (!text) return {};
    const data = JSON.parse(text);
    return data && typeof data === "object" ? data : {};
  } catch (e) {
    if (e && e.status === 413) throw e;
    return {};
  }
}
__name(readJsonBody, "readJsonBody");
function getBearerToken(request) {
  const authHeader = request.headers.get("Authorization");
  if (!authHeader) return null;
  return authHeader.replace(/^Bearer\s+/i, "").trim() || null;
}
__name(getBearerToken, "getBearerToken");
function normalizeProfile(row) {
  if (!row) return null;
  return {
    ...row,
    share_profile: !!row.share_profile,
    is_disabled: !!row.is_disabled,
    is_admin: !!row.is_admin,
    read_receipts_enabled: row.read_receipts_enabled !== 0 && row.read_receipts_enabled !== false
  };
}
__name(normalizeProfile, "normalizeProfile");
function normalizeBooleanFields(row, fields) {
  if (!row) return row;
  const out = { ...row };
  for (const field of fields) {
    if (field in out) out[field] = !!out[field];
  }
  return out;
}
__name(normalizeBooleanFields, "normalizeBooleanFields");
function validateUsername(rawUsername) {
  if (!rawUsername || typeof rawUsername !== "string" || rawUsername.trim().length === 0) {
    return { valid: false, error: "Dieser Profilname ist reserviert oder enth\xE4lt ung\xFCltige Zeichen." };
  }
  const trimmed = rawUsername.trim();
  const normalized = trimmed.normalize("NFKD");
  const homoglyphs = {
    "\u0430": "a",
    "\u03B1": "a",
    "\u0432": "b",
    "\u03B2": "b",
    "\u0441": "c",
    "\u03F2": "c",
    "\u0501": "d",
    "\u0435": "e",
    "\u03B5": "e",
    "\u0454": "e",
    "\u0192": "f",
    "\u0261": "g",
    "\u043D": "h",
    "\u0456": "i",
    "\u03B9": "i",
    "\xEF": "i",
    "\u0458": "j",
    "\u043A": "k",
    "\u03BA": "k",
    "\u043C": "m",
    "\u03BC": "m",
    "\u043F": "n",
    "\u03BD": "n",
    "\u043E": "o",
    "\u03BF": "o",
    "\xF8": "o",
    "\u0440": "p",
    "\u03C1": "p",
    "\u0433": "r",
    "\u0455": "s",
    "\u0442": "t",
    "\u03C4": "t",
    "\u03C5": "u",
    "\u03C9": "w",
    "\u0445": "x",
    "\u03C7": "x",
    "\u0443": "y",
    "\u03B6": "z"
  };
  let mapped = "";
  for (const char of normalized.toLowerCase()) {
    mapped += homoglyphs[char] || char;
  }
  const cleaned = mapped.replace(/[\u200B-\u200D\uFEFF\u00A0]/g, "").replace(/4/g, "a").replace(/@/g, "a").replace(/3/g, "e").replace(/1/g, "i").replace(/!/g, "i").replace(/\|/g, "i").replace(/0/g, "o").replace(/5/g, "s").replace(/\$/g, "s").replace(/7/g, "t").replace(/\+/g, "t").replace(/[^a-z0-9]/g, "");
  const blacklist = [
    "admin",
    "administrator",
    "support",
    "aegis",
    "squall",
    "system",
    "ceo",
    "chef",
    "boss",
    "official",
    "moderator",
    "mod",
    "root",
    "founder",
    "service",
    "help",
    "dev",
    "developer",
    "security",
    "staff",
    "owner"
  ];
  for (const term of blacklist) {
    if (cleaned.includes(term)) {
      return { valid: false, error: "Dieser Profilname ist reserviert oder enth\xE4lt ung\xFCltige Zeichen." };
    }
  }
  return { valid: true };
}
__name(validateUsername, "validateUsername");
function base64UrlToUint8Array(base64UrlString) {
  const padding = "=".repeat((4 - base64UrlString.length % 4) % 4);
  const base64 = (base64UrlString + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}
__name(base64UrlToUint8Array, "base64UrlToUint8Array");
function uint8ArrayToBase64Url(uint8Array) {
  let binary = "";
  for (let i = 0; i < uint8Array.length; i++) {
    binary += String.fromCharCode(uint8Array[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
__name(uint8ArrayToBase64Url, "uint8ArrayToBase64Url");
function uint8ArrayToBase64(uint8Array) {
  let binary = "";
  for (let i = 0; i < uint8Array.length; i++) {
    binary += String.fromCharCode(uint8Array[i]);
  }
  return btoa(binary);
}
__name(uint8ArrayToBase64, "uint8ArrayToBase64");
function base64ToUint8Array(base64) {
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}
__name(base64ToUint8Array, "base64ToUint8Array");
var ARGON2_PARAMS = { m: 19456, t: 2, p: 1, hashLength: 32 };
var SESSION_TTL_SECONDS = 24 * 3600;
function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}
__name(timingSafeEqual, "timingSafeEqual");
async function runArgon2id(password, salt, m, t, p, hashLength) {
  const key = await argon2id({
    password,
    salt,
    parallelism: p,
    iterations: t,
    memorySize: m,
    hashLength,
    outputType: "binary"
  });
  return new Uint8Array(key);
}
__name(runArgon2id, "runArgon2id");
async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await runArgon2id(password, salt, ARGON2_PARAMS.m, ARGON2_PARAMS.t, ARGON2_PARAMS.p, ARGON2_PARAMS.hashLength);
  return `argon2id$m=${ARGON2_PARAMS.m},t=${ARGON2_PARAMS.t},p=${ARGON2_PARAMS.p}$${uint8ArrayToBase64(salt)}$${uint8ArrayToBase64(hash)}`;
}
__name(hashPassword, "hashPassword");
function isLegacyPasswordHash(storedHash) {
  return typeof storedHash === "string" && storedHash.startsWith("pbkdf2$");
}
__name(isLegacyPasswordHash, "isLegacyPasswordHash");
async function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== "string") return false;
  if (storedHash.startsWith("argon2id$")) {
    const parts2 = storedHash.split("$");
    if (parts2.length !== 4) return false;
    const params = {};
    for (const kv of parts2[1].split(",")) {
      const [k, v] = kv.split("=");
      params[k] = parseInt(v, 10);
    }
    if (!params.m || !params.t || !params.p || params.m < 8192 || params.t < 1 || params.p < 1) return false;
    let salt2;
    let expected2;
    try {
      salt2 = base64ToUint8Array(parts2[2]);
      expected2 = base64ToUint8Array(parts2[3]);
    } catch (e) {
      return false;
    }
    try {
      const actual = await runArgon2id(password, salt2, params.m, params.t, params.p, expected2.length);
      return timingSafeEqual(uint8ArrayToBase64(actual), uint8ArrayToBase64(expected2));
    } catch (e) {
      return false;
    }
  }
  const parts = storedHash.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
  const iterations = parseInt(parts[1], 10);
  if (!iterations || iterations < 1e3) return false;
  let salt;
  let expected;
  try {
    salt = base64ToUint8Array(parts[2]);
    expected = base64ToUint8Array(parts[3]);
  } catch (e) {
    return false;
  }
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    keyMaterial,
    expected.length * 8
  );
  return timingSafeEqual(uint8ArrayToBase64(new Uint8Array(bits)), parts[3]);
}
__name(verifyPassword, "verifyPassword");
function getAuthSecret(env) {
  const secret = env.AUTH_SECRET;
  if (!secret || typeof secret !== "string" || secret.length < 16) {
    throw new Error("AUTH_SECRET ist nicht konfiguriert oder zu kurz (mindestens 16 Zeichen).");
  }
  return secret;
}
__name(getAuthSecret, "getAuthSecret");
async function getJwtKey(env) {
  const enc = new TextEncoder();
  return crypto.subtle.importKey("raw", enc.encode(getAuthSecret(env)), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
__name(getJwtKey, "getJwtKey");
async function signToken(env, user) {
  const enc = new TextEncoder();
  const header = { alg: "HS256", typ: "JWT" };
  const now = Math.floor(Date.now() / 1e3);
  const payload = {
    sub: user.id,
    username: user.username,
    tv: Number.isInteger(user.token_version) ? user.token_version : 0,
    jti: crypto.randomUUID(),
    iat: now,
    exp: now + SESSION_TTL_SECONDS
  };
  const headerB64 = uint8ArrayToBase64Url(enc.encode(JSON.stringify(header)));
  const payloadB64 = uint8ArrayToBase64Url(enc.encode(JSON.stringify(payload)));
  const unsigned = `${headerB64}.${payloadB64}`;
  const key = await getJwtKey(env);
  const signature = await crypto.subtle.sign("HMAC", key, enc.encode(unsigned));
  return `${unsigned}.${uint8ArrayToBase64Url(new Uint8Array(signature))}`;
}
__name(signToken, "signToken");
async function verifyToken(env, token) {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const enc = new TextEncoder();
    const unsigned = `${parts[0]}.${parts[1]}`;
    const key = await getJwtKey(env);
    const signature = base64UrlToUint8Array(parts[2]);
    const valid = await crypto.subtle.verify("HMAC", key, signature, enc.encode(unsigned));
    if (!valid) return null;
    const payloadStr = new TextDecoder().decode(base64UrlToUint8Array(parts[1]));
    const payload = JSON.parse(payloadStr);
    if (!payload || !payload.sub) return null;
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1e3)) return null;
    return { id: payload.sub, username: payload.username || null, tv: Number.isInteger(payload.tv) ? payload.tv : 0, jti: payload.jti || null };
  } catch (e) {
    return null;
  }
}
__name(verifyToken, "verifyToken");
function profileRoles(profile) {
  const roles = /* @__PURE__ */ new Set();
  if (profile && profile.role) roles.add(String(profile.role).toLowerCase());
  if (profile && profile.is_admin) roles.add("admin");
  return roles;
}
__name(profileRoles, "profileRoles");
async function verifyRoleToken(env, token, allowedRoles) {
  const authUser = await verifyToken(env, token);
  if (!authUser) return null;
  const prof = await env.DB.prepare("SELECT * FROM profiles WHERE id = ?").bind(authUser.id).first();
  if (!prof) return null;
  const profile = normalizeProfile(prof);
  if (profile.is_disabled) return null;
  if (Number(profile.token_version || 0) !== authUser.tv) return null;
  const roles = profileRoles(profile);
  const ok = allowedRoles.some((r) => roles.has(r));
  if (!ok) return null;
  return { user: { id: authUser.id, username: profile.username, main_number: profile.main_number }, profile, role: [...roles][0] || "user" };
}
__name(verifyRoleToken, "verifyRoleToken");
async function verifyAdminToken(env, token) {
  return verifyRoleToken(env, token, ["admin", "owner"]);
}
__name(verifyAdminToken, "verifyAdminToken");
async function getAuthUser(env, request) {
  const auth = await verifyToken(env, getBearerToken(request));
  if (!auth) return null;
  const row = await env.DB.prepare("SELECT * FROM profiles WHERE id = ?").bind(auth.id).first();
  if (!row) return null;
  const profile = normalizeProfile(row);
  if (profile.is_disabled) return null;
  if (Number(profile.token_version || 0) !== auth.tv) return null;
  return { user: { id: profile.id, username: profile.username, main_number: profile.main_number }, profile, auth };
}
__name(getAuthUser, "getAuthUser");
async function resolveUserIdFromNumber(env, number) {
  if (!number) return null;
  try {
    const prof = await env.DB.prepare("SELECT id FROM profiles WHERE main_number = ?").bind(number).first();
    if (prof && prof.id) return prof.id;
    const burner = await env.DB.prepare("SELECT user_id FROM disposable_numbers WHERE burner_number = ?").bind(number).first();
    if (burner && burner.user_id) return burner.user_id;
  } catch (e) {
  }
  return null;
}
__name(resolveUserIdFromNumber, "resolveUserIdFromNumber");
async function getSettingsMap(env) {
  const map = {};
  const res = await env.DB.prepare("SELECT key, value FROM system_settings").all();
  const rows = res && res.results || [];
  for (const row of rows) {
    try {
      map[row.key] = JSON.parse(row.value);
    } catch (e) {
      map[row.key] = row.value;
    }
  }
  return map;
}
__name(getSettingsMap, "getSettingsMap");
function getClientIp(request) {
  return request.headers.get("CF-Connecting-IP") || request.headers.get("X-Forwarded-For") || "unknown";
}
__name(getClientIp, "getClientIp");
async function checkRateLimit(env, key, limit, windowSeconds) {
  const now = Date.now();
  const windowMs = windowSeconds * 1e3;
  try {
    const row = await env.DB.prepare(
      `INSERT INTO rate_limits (key, count, reset_at) VALUES (?, 1, ?)
       ON CONFLICT(key) DO UPDATE SET
         count = CASE WHEN reset_at <= ? THEN 1 ELSE count + 1 END,
         reset_at = CASE WHEN reset_at <= ? THEN ? ELSE reset_at END
       RETURNING count, reset_at`
    ).bind(key, now + windowMs, now, now, now + windowMs).first();
    const count = row ? Number(row.count) || 0 : 1;
    const resetAt = row ? Number(row.reset_at) || now + windowMs : now + windowMs;
    if (count > limit) {
      return { allowed: false, retryAfter: Math.max(1, Math.ceil((resetAt - now) / 1e3)) };
    }
    return { allowed: true, retryAfter: 0 };
  } catch (e) {
    return { allowed: true, retryAfter: 0 };
  }
}
__name(checkRateLimit, "checkRateLimit");
async function auditLog(env, actorId, action, target = null, metadata = null) {
  try {
    await env.DB.prepare(
      "INSERT INTO admin_audit_log (id, actor_id, action, target, metadata, created_at) VALUES (?, ?, ?, ?, ?, ?)"
    ).bind(crypto.randomUUID(), actorId, action, target, metadata ? JSON.stringify(metadata) : null, (/* @__PURE__ */ new Date()).toISOString()).run();
  } catch (e) {
  }
}
__name(auditLog, "auditLog");
function generateTicketRef() {
  const bytes = crypto.getRandomValues(new Uint8Array(5));
  return "SQ-" + uint8ArrayToBase64Url(bytes).replace(/[^A-Za-z0-9]/g, "").slice(0, 10).toUpperCase();
}
__name(generateTicketRef, "generateTicketRef");

// src/push.js
async function getVapidPrivateKey(privateKeyB64Url, publicKeyB64Url) {
  if (privateKeyB64Url.startsWith("{")) {
    const jwk = JSON.parse(privateKeyB64Url);
    return crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  }
  const dBytes = base64UrlToUint8Array(privateKeyB64Url);
  if (dBytes.length === 32) {
    let pubJwk = {};
    if (publicKeyB64Url) {
      const pubBytes = base64UrlToUint8Array(publicKeyB64Url);
      if (pubBytes.length === 65 && pubBytes[0] === 4) {
        pubJwk = {
          x: uint8ArrayToBase64Url(pubBytes.subarray(1, 33)),
          y: uint8ArrayToBase64Url(pubBytes.subarray(33, 65))
        };
      }
    }
    return crypto.subtle.importKey(
      "jwk",
      { kty: "EC", crv: "P-256", d: uint8ArrayToBase64Url(dBytes), ...pubJwk },
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["sign"]
    );
  }
  return crypto.subtle.importKey("pkcs8", dBytes.buffer, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
}
__name(getVapidPrivateKey, "getVapidPrivateKey");
async function createVapidJwt(audience, subject, privateKeyB64Url, publicKeyB64Url) {
  const header = { alg: "ES256", typ: "JWT" };
  const payload = {
    aud: audience,
    exp: Math.floor(Date.now() / 1e3) + 12 * 3600,
    sub: subject || "mailto:admin@squall.internal"
  };
  const enc = new TextEncoder();
  const headerB64 = uint8ArrayToBase64Url(enc.encode(JSON.stringify(header)));
  const payloadB64 = uint8ArrayToBase64Url(enc.encode(JSON.stringify(payload)));
  const unsignedToken = `${headerB64}.${payloadB64}`;
  const cryptoKey = await getVapidPrivateKey(privateKeyB64Url, publicKeyB64Url);
  const signatureBuffer = await crypto.subtle.sign(
    { name: "ECDSA", hash: { name: "SHA-256" } },
    cryptoKey,
    enc.encode(unsignedToken)
  );
  return `${unsignedToken}.${uint8ArrayToBase64Url(new Uint8Array(signatureBuffer))}`;
}
__name(createVapidJwt, "createVapidJwt");
async function hkdfExtract(salt, ikm) {
  const hmacKey = await crypto.subtle.importKey(
    "raw",
    salt.byteLength > 0 ? salt : new Uint8Array(32),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", hmacKey, ikm));
}
__name(hkdfExtract, "hkdfExtract");
async function hkdfExpand(prk, info, length) {
  const hmacKey = await crypto.subtle.importKey("raw", prk, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const infoWithCounter = new Uint8Array(info.byteLength + 1);
  infoWithCounter.set(info, 0);
  infoWithCounter[info.byteLength] = 1;
  const result = await crypto.subtle.sign("HMAC", hmacKey, infoWithCounter);
  return new Uint8Array(result).subarray(0, length);
}
__name(hkdfExpand, "hkdfExpand");
async function encryptWebPushPayload(subscriptionKeys, payloadText) {
  if (!subscriptionKeys || !subscriptionKeys.p256dh || !subscriptionKeys.auth) return null;
  const userPubKeyBytes = base64UrlToUint8Array(subscriptionKeys.p256dh);
  const userAuthBytes = base64UrlToUint8Array(subscriptionKeys.auth);
  const localKeyPair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const localPubKeyBytes = new Uint8Array(await crypto.subtle.exportKey("raw", localKeyPair.publicKey));
  const userPubKey = await crypto.subtle.importKey("raw", userPubKeyBytes, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const sharedSecret = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: userPubKey }, localKeyPair.privateKey, 256));
  const prkKey = await hkdfExtract(userAuthBytes, sharedSecret);
  const enc = new TextEncoder();
  const webPushInfoLabel = enc.encode("WebPush: info\0");
  const infoKey = new Uint8Array(webPushInfoLabel.length + userPubKeyBytes.length + localPubKeyBytes.length);
  infoKey.set(webPushInfoLabel, 0);
  infoKey.set(userPubKeyBytes, webPushInfoLabel.length);
  infoKey.set(localPubKeyBytes, webPushInfoLabel.length + userPubKeyBytes.length);
  const ikm = await hkdfExpand(prkKey, infoKey, 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hkdfExtract(salt, ikm);
  const cek = await hkdfExpand(prk, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdfExpand(prk, enc.encode("Content-Encoding: nonce\0"), 12);
  const payloadBytes = enc.encode(payloadText);
  const paddedPayload = new Uint8Array(payloadBytes.length + 1);
  paddedPayload.set(payloadBytes, 0);
  paddedPayload[paddedPayload.length] = 2;
  const aesKey = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, ["encrypt"]);
  const ciphertextBuffer = await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aesKey, paddedPayload);
  const header = new Uint8Array(16 + 4 + 1 + 65);
  header.set(salt, 0);
  header[16] = 0;
  header[17] = 0;
  header[18] = 16;
  header[19] = 0;
  header[20] = 65;
  header.set(localPubKeyBytes, 21);
  const encryptedBody = new Uint8Array(header.length + ciphertextBuffer.byteLength);
  encryptedBody.set(header, 0);
  encryptedBody.set(new Uint8Array(ciphertextBuffer), header.length);
  return encryptedBody;
}
__name(encryptWebPushPayload, "encryptWebPushPayload");
function buildMessagePushPayload({ roomId, messageId, isCall = false }) {
  return {
    type: isCall ? "call" : "message",
    room_id: roomId || null,
    message_id: messageId || null,
    title: "SQUALL",
    body: isCall ? "Eingehender Anruf" : "Neue Nachricht"
  };
}
__name(buildMessagePushPayload, "buildMessagePushPayload");
async function sendWebPush(env, userId, payloadObj) {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return;
  try {
    const res = await env.DB.prepare("SELECT subscription FROM push_subscriptions WHERE user_id = ?").bind(userId).all();
    const rows = res && res.results || [];
    for (const record of rows) {
      let sub;
      try {
        sub = JSON.parse(record.subscription);
      } catch (e) {
        continue;
      }
      if (!sub || !sub.endpoint) continue;
      try {
        const endpointUrl = new URL(sub.endpoint);
        const jwt = await createVapidJwt(endpointUrl.origin, env.VAPID_SUBJECT, env.VAPID_PRIVATE_KEY, env.VAPID_PUBLIC_KEY);
        const pushHeaders = {
          "Authorization": `vapid t=${jwt}, k=${env.VAPID_PUBLIC_KEY}`,
          "TTL": "86400",
          "Urgency": payloadObj.type === "call" ? "high" : "normal"
        };
        let bodyData = null;
        if (sub.keys) {
          bodyData = await encryptWebPushPayload(sub.keys, JSON.stringify(payloadObj));
          if (bodyData) {
            pushHeaders["Content-Type"] = "application/octet-stream";
            pushHeaders["Content-Encoding"] = "aes128gcm";
          }
        }
        const pushRes = await fetch(sub.endpoint, { method: "POST", headers: pushHeaders, body: bodyData });
        if (pushRes.status === 404 || pushRes.status === 410) {
          await env.DB.prepare("DELETE FROM push_subscriptions WHERE user_id = ? AND subscription = ?").bind(userId, record.subscription).run();
        }
      } catch (err) {
        console.error("Push delivery error:", err);
      }
    }
  } catch (err) {
    console.error("sendWebPush error:", err);
  }
}
__name(sendWebPush, "sendWebPush");
var FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
var fcmTokenCache = { accessToken: null, expiresAt: 0, cacheKey: null };
function parseFirebaseServiceAccount(raw) {
  if (!raw) return null;
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!parsed || !parsed.client_email || !parsed.private_key || !parsed.project_id) {
      console.error("FIREBASE_SERVICE_ACCOUNT unvollst\xE4ndig (project_id, client_email, private_key n\xF6tig).");
      return null;
    }
    return parsed;
  } catch (e) {
    console.error("FIREBASE_SERVICE_ACCOUNT ist kein g\xFCltiges JSON.");
    return null;
  }
}
__name(parseFirebaseServiceAccount, "parseFirebaseServiceAccount");
function pemPrivateKeyToBuffer(pem) {
  const normalized = String(pem || "").replace(/\\n/g, "\n");
  const b64 = normalized.replace(/-----BEGIN PRIVATE KEY-----/g, "").replace(/-----END PRIVATE KEY-----/g, "").replace(/\s+/g, "");
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}
__name(pemPrivateKeyToBuffer, "pemPrivateKeyToBuffer");
async function getFcmAccessToken(serviceAccount) {
  const now = Math.floor(Date.now() / 1e3);
  const cacheKey = `${serviceAccount.project_id}:${serviceAccount.client_email}`;
  if (fcmTokenCache.accessToken && fcmTokenCache.cacheKey === cacheKey && fcmTokenCache.expiresAt > now + 60) {
    return fcmTokenCache.accessToken;
  }
  const enc = new TextEncoder();
  const headerB64 = uint8ArrayToBase64Url(enc.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const payloadB64 = uint8ArrayToBase64Url(enc.encode(JSON.stringify({
    iss: serviceAccount.client_email,
    scope: FCM_SCOPE,
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600
  })));
  const unsignedToken = `${headerB64}.${payloadB64}`;
  const privateKey = await crypto.subtle.importKey(
    "pkcs8",
    pemPrivateKeyToBuffer(serviceAccount.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", privateKey, enc.encode(unsignedToken));
  const assertion = `${unsignedToken}.${uint8ArrayToBase64Url(new Uint8Array(signature))}`;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `grant_type=${encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer")}&assertion=${encodeURIComponent(assertion)}`
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`OAuth ${res.status}: ${text.slice(0, 200)}`);
  }
  const data = await res.json();
  if (!data || !data.access_token) throw new Error("OAuth-Antwort ohne access_token");
  const expiresIn = Number(data.expires_in) || 3600;
  fcmTokenCache = { accessToken: data.access_token, expiresAt: now + expiresIn, cacheKey };
  return data.access_token;
}
__name(getFcmAccessToken, "getFcmAccessToken");
function buildFcmMessage(token, payloadObj) {
  const type = payloadObj.type || "message";
  const isCall = type === "call";
  const title = payloadObj.title || "SQUALL";
  const body = payloadObj.body || (isCall ? "Eingehender Anruf..." : "Neue Nachricht");
  return {
    message: {
      token,
      notification: { title, body },
      data: {
        type: String(type),
        ...payloadObj.room_id ? { room_id: String(payloadObj.room_id) } : {},
        ...payloadObj.message_id ? { message_id: String(payloadObj.message_id) } : {}
      },
      android: {
        priority: "high",
        ttl: isCall ? "60s" : "86400s",
        notification: {
          channel_id: isCall ? "aegis_calls" : "aegis_messages",
          tag: isCall ? "aegis-call" : "aegis-message",
          notification_priority: isCall ? "PRIORITY_MAX" : "PRIORITY_DEFAULT",
          visibility: "PUBLIC"
        }
      }
    }
  };
}
__name(buildFcmMessage, "buildFcmMessage");
async function sendFcmPush(env, userId, payloadObj) {
  const serviceAccount = parseFirebaseServiceAccount(env.FIREBASE_SERVICE_ACCOUNT);
  if (!serviceAccount) return;
  try {
    const res = await env.DB.prepare("SELECT token FROM fcm_tokens WHERE user_id = ?").bind(userId).all();
    const rows = res && res.results || [];
    if (!rows.length) return;
    let accessToken;
    try {
      accessToken = await getFcmAccessToken(serviceAccount);
    } catch (err) {
      console.error("FCM OAuth error:", err);
      return;
    }
    const endpoint = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(serviceAccount.project_id)}/messages:send`;
    const postFcm = /* @__PURE__ */ __name((fcmToken) => fetch(endpoint, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${accessToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(buildFcmMessage(fcmToken, payloadObj))
    }), "postFcm");
    for (const row of rows) {
      if (!row.token) continue;
      try {
        let fcmRes = await postFcm(row.token);
        if (fcmRes.status === 401) {
          fcmTokenCache = { accessToken: null, expiresAt: 0, cacheKey: null };
          try {
            accessToken = await getFcmAccessToken(serviceAccount);
            fcmRes = await postFcm(row.token);
          } catch (retryErr) {
            console.error("FCM OAuth retry error:", retryErr);
            continue;
          }
        }
        if (fcmRes.ok) continue;
        const raw = await fcmRes.text().catch(() => "");
        let errorCode = "";
        let errorMessage = "";
        try {
          const errJson = JSON.parse(raw);
          const err = errJson && errJson.error || {};
          errorMessage = String(err.message || "");
          const details = Array.isArray(err.details) ? err.details : [];
          const detail = details.find((d) => d && d.errorCode);
          errorCode = detail ? String(detail.errorCode) : String(err.status || "");
        } catch (e) {
        }
        const invalidToken = fcmRes.status === 404 || errorCode === "UNREGISTERED" || /registration token|requested entity was not found/i.test(errorMessage);
        if (invalidToken) {
          await env.DB.prepare("DELETE FROM fcm_tokens WHERE token = ?").bind(row.token).run();
        } else {
          console.error("FCM push error:", fcmRes.status, errorCode, errorMessage.slice(0, 200));
        }
      } catch (err) {
        console.error("FCM delivery error:", err);
      }
    }
  } catch (err) {
    console.error("sendFcmPush error:", err);
  }
}
__name(sendFcmPush, "sendFcmPush");
async function sendPushNotification(env, userId, payloadObj) {
  if (!userId || !env.DB) return;
  const jobs = [];
  if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) jobs.push(sendWebPush(env, userId, payloadObj));
  if (env.FIREBASE_SERVICE_ACCOUNT) jobs.push(sendFcmPush(env, userId, payloadObj));
  if (jobs.length) await Promise.allSettled(jobs);
}
__name(sendPushNotification, "sendPushNotification");

// src/messages.js
var RETENTION_DURATION_VALUES = [3600, 86400, 604800, 2592e3];
var MAX_MESSAGE_BYTES = 512 * 1024;
var cachedHmacKey = { secret: null, key: null };
async function getRoomHmacKey(env) {
  const secret = env.ROOM_ID_SECRET || env.AUTH_SECRET || "squall-dev-room-secret-change-me";
  if (cachedHmacKey.secret === secret && cachedHmacKey.key) return cachedHmacKey.key;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  cachedHmacKey = { secret, key };
  return key;
}
__name(getRoomHmacKey, "getRoomHmacKey");
function base64UrlFromBytes(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
__name(base64UrlFromBytes, "base64UrlFromBytes");
async function getRoomIdForUsers(env, a, b) {
  const sorted = [String(a), String(b)].sort().join("|");
  const key = await getRoomHmacKey(env);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode("squall-room-v1|" + sorted));
  return "r_" + base64UrlFromBytes(new Uint8Array(sig)).slice(0, 32);
}
__name(getRoomIdForUsers, "getRoomIdForUsers");
async function roomIdForUsers(env, a, b) {
  return getRoomIdForUsers(env, a, b);
}
__name(roomIdForUsers, "roomIdForUsers");
function parseRoomId(roomId) {
  if (typeof roomId !== "string" || !roomId.startsWith("u:")) return null;
  const parts = roomId.slice(2).split(":");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  return { userIds: parts };
}
__name(parseRoomId, "parseRoomId");
async function ensureRoomParticipants(env, roomId, userIds) {
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const unique = [...new Set((userIds || []).filter(Boolean))];
  const stmts = [
    env.DB.prepare("INSERT OR IGNORE INTO chat_rooms (room_id, created_at) VALUES (?, ?)").bind(roomId, nowIso)
  ];
  for (const uid of unique) {
    stmts.push(env.DB.prepare(
      "INSERT OR IGNORE INTO chat_participants (room_id, user_id, joined_at) VALUES (?, ?, ?)"
    ).bind(roomId, uid, nowIso));
  }
  await env.DB.batch(stmts);
}
__name(ensureRoomParticipants, "ensureRoomParticipants");
async function getRoomParticipants(env, roomId) {
  const res = await env.DB.prepare("SELECT user_id FROM chat_participants WHERE room_id = ?").bind(roomId).all();
  let ids = (res && res.results || []).map((r) => r.user_id);
  if (!ids.length) {
    const legacy = parseRoomId(roomId);
    if (legacy) ids = legacy.userIds;
  }
  return [...new Set(ids)];
}
__name(getRoomParticipants, "getRoomParticipants");
async function ensureLegacyRoomsMigrated(env) {
  try {
    const flag = await env.DB.prepare("SELECT value FROM system_settings WHERE key = 'legacy_rooms_migrated_v1'").first();
    if (flag) return { migrated: 0 };
    const rowsRes = await env.DB.prepare(
      `SELECT DISTINCT room_id FROM messages WHERE room_id LIKE 'u:%'
       UNION SELECT DISTINCT room_id FROM chats WHERE room_id LIKE 'u:%'
       UNION SELECT DISTINCT room_id FROM chat_user_state WHERE room_id LIKE 'u:%'`
    ).all();
    let migrated = 0;
    for (const row of rowsRes && rowsRes.results || []) {
      const oldId = row.room_id;
      const parsed = parseRoomId(oldId);
      if (!parsed) continue;
      const newId = await getRoomIdForUsers(env, parsed.userIds[0], parsed.userIds[1]);
      const nowIso = (/* @__PURE__ */ new Date()).toISOString();
      await env.DB.batch([
        env.DB.prepare("UPDATE messages SET room_id = ? WHERE room_id = ?").bind(newId, oldId),
        env.DB.prepare("UPDATE chat_user_state SET room_id = ? WHERE room_id = ?").bind(newId, oldId),
        env.DB.prepare("INSERT OR IGNORE INTO chat_rooms (room_id, created_at) VALUES (?, ?)").bind(newId, nowIso),
        ...parsed.userIds.map(
          (uid) => env.DB.prepare("INSERT OR IGNORE INTO chat_participants (room_id, user_id, joined_at) VALUES (?, ?, ?)").bind(newId, uid, nowIso)
        )
      ]);
      const oldChat = await env.DB.prepare("SELECT * FROM chats WHERE room_id = ?").bind(oldId).first();
      if (oldChat) {
        await env.DB.prepare(
          `INSERT OR IGNORE INTO chats (room_id, retention_mode, retention_seconds, created_at, updated_at, updated_by)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).bind(newId, oldChat.retention_mode, oldChat.retention_seconds, oldChat.created_at, oldChat.updated_at, oldChat.updated_by).run();
        await env.DB.prepare("DELETE FROM chats WHERE room_id = ?").bind(oldId).run();
      }
      migrated++;
    }
    await env.DB.prepare(
      `INSERT INTO system_settings (key, value) VALUES ('legacy_rooms_migrated_v1', '{"done":true}') ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    ).run();
    return { migrated };
  } catch (e) {
    return { migrated: 0, error: e.message };
  }
}
__name(ensureLegacyRoomsMigrated, "ensureLegacyRoomsMigrated");
function base64ByteLength(value) {
  if (typeof value !== "string") return -1;
  const clean = value.trim().replace(/-/g, "+").replace(/_/g, "/");
  if (!clean || !/^[A-Za-z0-9+/]+={0,2}$/.test(clean)) return -1;
  if (clean.length % 4 === 1) return -1;
  let padding = 0;
  if (clean.endsWith("==")) padding = 2;
  else if (clean.endsWith("=")) padding = 1;
  return Math.floor(clean.length * 3 / 4) - padding;
}
__name(base64ByteLength, "base64ByteLength");
function parseEncryptedPayload(input) {
  let obj = input;
  if (typeof input === "string") {
    try {
      obj = JSON.parse(input);
    } catch (e) {
      throw httpError(400, "encrypted_payload muss ein g\xFCltiges E2EE-JSON-Objekt sein.");
    }
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    throw httpError(400, "encrypted_payload muss ein E2EE-Objekt mit ivB64 und ciphertextB64 sein.");
  }
  const ivB64 = obj.ivB64;
  const ciphertextB64 = obj.ciphertextB64;
  if (typeof ivB64 !== "string" || typeof ciphertextB64 !== "string") {
    throw httpError(400, "Verschl\xFCsselte Nachricht ben\xF6tigt ivB64 und ciphertextB64.");
  }
  const ivBytes = base64ByteLength(ivB64);
  const ctBytes = base64ByteLength(ciphertextB64);
  if (ivBytes !== 12) throw httpError(400, "IV/Nonce muss exakt 12 Byte lang sein.");
  if (ctBytes <= 0) throw httpError(413, "Ciphertext fehlt.");
  if (ctBytes > MAX_MESSAGE_BYTES) throw httpError(413, "Nachricht ist zu gro\xDF.");
  const protocolVersion = obj.v === 2 ? 2 : 1;
  const envelope = { ivB64, ciphertextB64 };
  if (protocolVersion === 2) {
    if (obj.ephemeral_key !== void 0) envelope.ephemeral_key = String(obj.ephemeral_key).slice(0, 512);
    if (obj.sender_key_id !== void 0) envelope.sender_key_id = String(obj.sender_key_id).slice(0, 128);
    if (obj.epoch !== void 0) envelope.epoch = Number.isInteger(obj.epoch) ? obj.epoch : parseInt(obj.epoch, 10) || 0;
    if (obj.ratchet_header !== void 0) envelope.ratchet_header = obj.ratchet_header;
    envelope.v = 2;
  }
  return {
    encryptedPayload: JSON.stringify(envelope),
    ciphertext: ciphertextB64,
    iv: ivB64,
    protocolVersion,
    senderKeyId: protocolVersion === 2 && typeof obj.sender_key_id === "string" ? obj.sender_key_id.slice(0, 128) : null,
    epoch: protocolVersion === 2 && obj.epoch !== void 0 ? Number.isInteger(obj.epoch) ? obj.epoch : parseInt(obj.epoch, 10) || 0 : null,
    ratchetHeader: protocolVersion === 2 && obj.ratchet_header !== void 0 ? JSON.stringify(obj.ratchet_header) : null
  };
}
__name(parseEncryptedPayload, "parseEncryptedPayload");
function serializeMessage(row, options = {}) {
  if (!row) return null;
  const includeDelivered = options.includeDelivered !== false;
  const includeRead = options.includeRead === true;
  return {
    id: row.id,
    room_id: row.room_id,
    sender_id: row.sender_id,
    recipient_id: row.recipient_id,
    sender_number: row.sender_number,
    recipient_number: row.recipient_number,
    encrypted_payload: row.encrypted_payload,
    ciphertext: row.ciphertext || null,
    iv: row.iv || null,
    protocol_version: row.protocol_version || 1,
    sender_key_id: row.sender_key_id || null,
    epoch: row.epoch || null,
    ratchet_header: row.ratchet_header || null,
    created_at: row.created_at,
    expires_at: row.expires_at || null,
    view_once: !!row.view_once,
    viewed_at: row.viewed_at || null,
    delivered_at: includeDelivered ? row.delivered_at || null : null,
    read_at: includeRead ? row.read_at || null : null
  };
}
__name(serializeMessage, "serializeMessage");
function readReceiptsEnabledFromRow(row) {
  if (!row) return true;
  return row.read_receipts_enabled !== 0 && row.read_receipts_enabled !== false;
}
__name(readReceiptsEnabledFromRow, "readReceiptsEnabledFromRow");
async function getParticipantReadReceiptPrefs(env, userIds) {
  const unique = [...new Set((userIds || []).filter(Boolean))];
  const prefs = {};
  if (!unique.length) return prefs;
  unique.forEach((id) => {
    prefs[id] = true;
  });
  const placeholders = unique.map(() => "?").join(", ");
  const rows = await env.DB.prepare(
    `SELECT id, read_receipts_enabled FROM profiles WHERE id IN (${placeholders})`
  ).bind(...unique).all();
  for (const row of rows && rows.results || []) {
    prefs[row.id] = readReceiptsEnabledFromRow(row);
  }
  return prefs;
}
__name(getParticipantReadReceiptPrefs, "getParticipantReadReceiptPrefs");
async function getOwnedNumbers(env, userId) {
  const numbers = [];
  const prof = await env.DB.prepare("SELECT main_number FROM profiles WHERE id = ?").bind(userId).first();
  if (prof && prof.main_number) numbers.push(prof.main_number);
  const burners = await env.DB.prepare("SELECT burner_number FROM disposable_numbers WHERE user_id = ?").bind(userId).all();
  for (const row of burners && burners.results || []) numbers.push(row.burner_number);
  return numbers;
}
__name(getOwnedNumbers, "getOwnedNumbers");
async function getChatSettings(env, roomId) {
  const row = await env.DB.prepare("SELECT retention_mode, retention_seconds FROM chats WHERE room_id = ?").bind(roomId).first();
  let mode = row && row.retention_mode;
  if (mode !== "view_once" && mode !== "duration") mode = "forever";
  return {
    retention_mode: mode,
    retention_seconds: mode === "duration" ? row.retention_seconds || null : null
  };
}
__name(getChatSettings, "getChatSettings");
async function storeEncryptedMessage(env, { senderId, senderNumber, recipientNumber, encryptedPayload }) {
  if (!senderId) throw httpError(401, "Nicht autorisiert.");
  if (!recipientNumber || typeof recipientNumber !== "string") throw httpError(400, "recipient_number erforderlich.");
  const parsed = parseEncryptedPayload(encryptedPayload);
  const recipientId = await resolveUserIdFromNumber(env, recipientNumber.trim());
  if (!recipientId) throw httpError(404, "Empf\xE4nger nicht gefunden oder inaktiv.");
  const roomId = await getRoomIdForUsers(env, senderId, recipientId);
  await ensureRoomParticipants(env, roomId, [senderId, recipientId]);
  const settings = await getChatSettings(env, roomId);
  const now = /* @__PURE__ */ new Date();
  const nowIso = now.toISOString();
  let expiresAt = null;
  if (settings.retention_mode === "duration" && settings.retention_seconds) {
    expiresAt = new Date(now.getTime() + Number(settings.retention_seconds) * 1e3).toISOString();
  }
  const viewOnce = settings.retention_mode === "view_once" ? 1 : 0;
  const id = crypto.randomUUID();
  try {
    await env.DB.prepare(
      `INSERT INTO messages
        (id, room_id, sender_id, recipient_id, sender_number, recipient_number, encrypted_payload, ciphertext, iv,
         protocol_version, sender_key_id, epoch, ratchet_header, created_at, expires_at, view_once, viewed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`
    ).bind(
      id,
      roomId,
      senderId,
      recipientId,
      senderNumber || "",
      recipientNumber.trim(),
      parsed.encryptedPayload,
      parsed.ciphertext,
      parsed.iv,
      parsed.protocolVersion,
      parsed.senderKeyId,
      parsed.epoch,
      parsed.ratchetHeader,
      nowIso,
      expiresAt,
      viewOnce
    ).run();
  } catch (e) {
    throw httpError(500, e.message || "Nachricht konnte nicht in D1 gespeichert werden.");
  }
  const row = await env.DB.prepare("SELECT * FROM messages WHERE id = ?").bind(id).first();
  return {
    message: serializeMessage(row),
    roomId,
    recipientId,
    senderNumber: senderNumber || "",
    recipientNumber: recipientNumber.trim()
  };
}
__name(storeEncryptedMessage, "storeEncryptedMessage");
async function getRoomMessages(env, { userId, roomId, limit = 30, before = null }) {
  if (typeof roomId !== "string" || !(roomId.startsWith("r_") || roomId.startsWith("u:"))) {
    throw httpError(400, "Ung\xFCltige Raum-ID.");
  }
  const participants = await getRoomParticipants(env, roomId);
  if (!participants.length) throw httpError(404, "Raum nicht gefunden.");
  if (!participants.includes(userId)) throw httpError(403, "Kein Zugriff auf diesen Chat.");
  let cap = parseInt(limit, 10);
  if (!cap || cap < 1) cap = 30;
  if (cap > 100) cap = 100;
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const state = await env.DB.prepare("SELECT cleared_before FROM chat_user_state WHERE user_id = ? AND room_id = ?").bind(userId, roomId).first();
  const clearedBefore = state && state.cleared_before ? state.cleared_before : null;
  const settings = await getChatSettings(env, roomId);
  const participantPrefs = await getParticipantReadReceiptPrefs(env, participants);
  const viewerReadEnabled = participantPrefs[userId] !== false;
  const peerId = participants.find((id) => id !== userId) || userId;
  const peerReadEnabled = participantPrefs[peerId] !== false;
  const canSeeReadReceipts = viewerReadEnabled && peerReadEnabled;
  let cursorCreated = null;
  let cursorId = null;
  if (before) {
    const raw = String(before);
    const idx = raw.lastIndexOf("|");
    if (idx > 0) {
      cursorCreated = raw.slice(0, idx);
      cursorId = raw.slice(idx + 1);
    } else {
      cursorCreated = raw;
    }
  }
  let sql = "SELECT * FROM messages WHERE room_id = ? AND (expires_at IS NULL OR expires_at > ?) AND viewed_at IS NULL";
  const binds = [roomId, nowIso];
  if (clearedBefore) {
    sql += " AND created_at > ?";
    binds.push(clearedBefore);
  }
  if (cursorCreated) {
    if (cursorId) {
      sql += " AND (created_at < ? OR (created_at = ? AND id < ?))";
      binds.push(cursorCreated, cursorCreated, cursorId);
    } else {
      sql += " AND created_at < ?";
      binds.push(cursorCreated);
    }
  }
  sql += " ORDER BY created_at DESC, id DESC LIMIT ?";
  binds.push(cap + 1);
  const res = await env.DB.prepare(sql).bind(...binds).all();
  let rows = res && res.results || [];
  const hasMore = rows.length > cap;
  if (hasMore) rows = rows.slice(0, cap);
  const oldest = rows.length ? rows[rows.length - 1] : null;
  const messages = rows.reverse().map((row) => {
    const own = row.sender_id === userId;
    return serializeMessage(row, {
      includeDelivered: own,
      includeRead: own && canSeeReadReceipts
    });
  });
  return {
    room_id: roomId,
    messages,
    has_more: hasMore,
    next_before: hasMore && oldest ? `${oldest.created_at}|${oldest.id}` : null,
    retention_mode: settings.retention_mode,
    retention_seconds: settings.retention_seconds,
    read_receipts_enabled: viewerReadEnabled
  };
}
__name(getRoomMessages, "getRoomMessages");
async function resolvePeerUser(env, userId, peerParam) {
  const raw = String(peerParam || "").trim();
  if (!raw) throw httpError(400, "Peer erforderlich.");
  const normalized = raw === "111111" || raw === "000000" ? "11111111" : raw;
  let peer = null;
  if (/^\d{6,8}$/.test(normalized)) {
    peer = await env.DB.prepare("SELECT id, username, display_name, main_number FROM profiles WHERE main_number = ?").bind(normalized).first();
    if (!peer) {
      peer = await env.DB.prepare(
        `SELECT p.id, p.username, p.display_name, p.main_number
         FROM disposable_numbers d JOIN profiles p ON p.id = d.user_id
         WHERE d.burner_number = ? AND d.active = 1`
      ).bind(normalized).first();
    }
  } else {
    peer = await env.DB.prepare("SELECT id, username, display_name, main_number FROM profiles WHERE lower(username) = lower(?)").bind(raw).first();
  }
  if (!peer) {
    peer = await env.DB.prepare("SELECT id, username, display_name, main_number FROM profiles WHERE id = ?").bind(raw).first();
  }
  if (!peer) throw httpError(404, "Peer nicht gefunden.");
  return {
    id: peer.id,
    username: peer.username,
    display_name: peer.display_name || null,
    main_number: peer.main_number,
    room_id: await getRoomIdForUsers(env, userId, peer.id)
  };
}
__name(resolvePeerUser, "resolvePeerUser");
async function getConversationMessages(env, { userId, peerParam, limit, before }) {
  await ensureLegacyRoomsMigrated(env);
  const peer = await resolvePeerUser(env, userId, peerParam);
  const room = await getRoomMessages(env, { userId, roomId: peer.room_id, limit, before });
  return { ...room, peer };
}
__name(getConversationMessages, "getConversationMessages");
async function getChatsForUser(env, userId) {
  await ensureLegacyRoomsMigrated(env);
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const res = await env.DB.prepare(
    `SELECT m.room_id, MAX(m.created_at) AS last_message_at, COUNT(*) AS message_count
     FROM messages m
     LEFT JOIN chat_user_state s ON s.user_id = ? AND s.room_id = m.room_id
     WHERE (m.sender_id = ? OR m.recipient_id = ?)
       AND (m.expires_at IS NULL OR m.expires_at > ?)
       AND m.viewed_at IS NULL
       AND (s.cleared_before IS NULL OR m.created_at > s.cleared_before)
     GROUP BY m.room_id
     ORDER BY last_message_at DESC`
  ).bind(userId, userId, userId, nowIso).all();
  const rows = res && res.results || [];
  const chats = [];
  for (const row of rows) {
    const participants = await getRoomParticipants(env, row.room_id);
    if (!participants.length) continue;
    const peerId = participants.find((id) => id !== userId) || userId;
    const peer = await env.DB.prepare("SELECT id, username, display_name, main_number FROM profiles WHERE id = ?").bind(peerId).first();
    const settings = await getChatSettings(env, row.room_id);
    chats.push({
      room_id: row.room_id,
      peer: peer ? { id: peer.id, username: peer.username, display_name: peer.display_name || null, main_number: peer.main_number } : null,
      last_message_at: row.last_message_at,
      message_count: Number(row.message_count) || 0,
      retention_mode: settings.retention_mode,
      retention_seconds: settings.retention_seconds
    });
  }
  return { chats };
}
__name(getChatsForUser, "getChatsForUser");
async function setChatRetention(env, { userId, roomId, retentionMode, retentionSeconds }) {
  const participants = await getRoomParticipants(env, roomId);
  if (!participants.length) throw httpError(400, "Ung\xFCltige Raum-ID.");
  if (!participants.includes(userId)) throw httpError(403, "Kein Zugriff auf diesen Chat.");
  const mode = String(retentionMode || "forever");
  if (mode !== "forever" && mode !== "view_once" && mode !== "duration") {
    throw httpError(400, "Ung\xFCltiger Aufbewahrungsmodus.");
  }
  let seconds = null;
  if (mode === "duration") {
    const parsedSeconds = parseInt(retentionSeconds, 10);
    if (!RETENTION_DURATION_VALUES.includes(parsedSeconds)) {
      throw httpError(400, "Ung\xFCltige Aufbewahrungsdauer.");
    }
    seconds = parsedSeconds;
  }
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  await env.DB.prepare(
    `INSERT INTO chats (room_id, retention_mode, retention_seconds, created_at, updated_at, updated_by)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(room_id) DO UPDATE SET
       retention_mode = excluded.retention_mode,
       retention_seconds = excluded.retention_seconds,
       updated_at = excluded.updated_at,
       updated_by = excluded.updated_by`
  ).bind(roomId, mode, seconds, nowIso, nowIso, userId).run();
  if (mode === "forever") {
    await env.DB.prepare("UPDATE messages SET expires_at = NULL, view_once = 0 WHERE room_id = ? AND viewed_at IS NULL").bind(roomId).run();
  } else if (mode === "view_once") {
    await env.DB.prepare("UPDATE messages SET expires_at = NULL, view_once = 1 WHERE room_id = ? AND viewed_at IS NULL").bind(roomId).run();
  } else {
    await env.DB.prepare(
      `UPDATE messages
       SET view_once = 0,
           expires_at = strftime('%Y-%m-%dT%H:%M:%fZ', julianday(created_at) + (? / 86400.0))
       WHERE room_id = ? AND viewed_at IS NULL`
    ).bind(seconds, roomId).run();
  }
  const expired = await env.DB.prepare("SELECT id FROM messages WHERE room_id = ? AND expires_at IS NOT NULL AND expires_at <= ?").bind(roomId, nowIso).all();
  const purgedIds = (expired && expired.results || []).map((r) => r.id);
  if (purgedIds.length) {
    await env.DB.prepare("DELETE FROM messages WHERE room_id = ? AND expires_at IS NOT NULL AND expires_at <= ?").bind(roomId, nowIso).run();
  }
  return {
    success: true,
    room_id: roomId,
    retention_mode: mode,
    retention_seconds: seconds,
    purged_ids: purgedIds,
    participants
  };
}
__name(setChatRetention, "setChatRetention");
async function deleteChatForUser(env, { userId, roomId }) {
  const participants = await getRoomParticipants(env, roomId);
  if (!participants.length) throw httpError(400, "Ung\xFCltige Raum-ID.");
  if (!participants.includes(userId)) throw httpError(403, "Kein Zugriff auf diesen Chat.");
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  await env.DB.prepare(
    `INSERT INTO chat_user_state (user_id, room_id, cleared_before, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id, room_id) DO UPDATE SET cleared_before = excluded.cleared_before, updated_at = excluded.updated_at`
  ).bind(userId, roomId, nowIso, nowIso).run();
  const states = await env.DB.prepare("SELECT user_id, cleared_before FROM chat_user_state WHERE room_id = ?").bind(roomId).all();
  const stateRows = states && states.results || [];
  const allCleared = participants.every((pid) => stateRows.some((s) => s.user_id === pid && s.cleared_before));
  if (allCleared) {
    const cutoff = participants.map((pid) => stateRows.find((s) => s.user_id === pid).cleared_before).sort()[0];
    await env.DB.prepare("DELETE FROM messages WHERE room_id = ? AND created_at <= ?").bind(roomId, cutoff).run();
  }
  return { success: true, room_id: roomId, cleared_before: nowIso, participants };
}
__name(deleteChatForUser, "deleteChatForUser");
async function deleteAllChatsForUser(env, userId) {
  const res = await env.DB.prepare(
    `SELECT DISTINCT room_id FROM (
       SELECT room_id FROM messages WHERE sender_id = ? OR recipient_id = ?
       UNION
       SELECT room_id FROM chat_user_state WHERE user_id = ?
       UNION
       SELECT room_id FROM chats WHERE updated_by = ?
     ) ORDER BY room_id`
  ).bind(userId, userId, userId, userId).all();
  const rows = res && res.results || [];
  const deleted = [];
  for (const row of rows) {
    const participants = await getRoomParticipants(env, row.room_id);
    if (!participants.length) continue;
    const result = await deleteChatForUser(env, { userId, roomId: row.room_id });
    deleted.push({ room_id: result.room_id, participants: result.participants });
  }
  return { success: true, deleted_rooms: deleted.length, rooms: deleted };
}
__name(deleteAllChatsForUser, "deleteAllChatsForUser");
async function markMessagesDelivered(env, { userId, messageIds }) {
  if (!userId) throw httpError(401, "Nicht autorisiert.");
  const ids = [...new Set((Array.isArray(messageIds) ? messageIds : []).map((id) => String(id || "").trim()).filter(Boolean))].slice(0, 100);
  if (!ids.length) return { success: true, delivered_at: null, groups: [] };
  const placeholders = ids.map(() => "?").join(", ");
  const res = await env.DB.prepare(
    `SELECT id, room_id, sender_id, recipient_id, delivered_at FROM messages
     WHERE id IN (${placeholders}) AND recipient_id = ?`
  ).bind(...ids, userId).all();
  const rows = (res && res.results || []).filter((row) => row.sender_id !== userId && !row.delivered_at);
  if (!rows.length) return { success: true, delivered_at: null, groups: [] };
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const rowPlaceholders = rows.map(() => "?").join(", ");
  await env.DB.prepare(
    `UPDATE messages SET delivered_at = ?
     WHERE id IN (${rowPlaceholders}) AND recipient_id = ? AND delivered_at IS NULL`
  ).bind(nowIso, ...rows.map((row) => row.id), userId).run();
  const groupsByKey = /* @__PURE__ */ new Map();
  for (const row of rows) {
    const key = `${row.room_id}|${row.sender_id}`;
    if (!groupsByKey.has(key)) {
      groupsByKey.set(key, {
        room_id: row.room_id,
        sender_id: row.sender_id,
        recipient_id: userId,
        message_ids: [],
        delivered_at: nowIso,
        read_at: null
      });
    }
    groupsByKey.get(key).message_ids.push(row.id);
  }
  return { success: true, delivered_at: nowIso, groups: [...groupsByKey.values()] };
}
__name(markMessagesDelivered, "markMessagesDelivered");
async function markRoomRead(env, { userId, roomId }) {
  if (!userId) throw httpError(401, "Nicht autorisiert.");
  const participants = await getRoomParticipants(env, roomId);
  if (!participants.length) throw httpError(400, "Ung\xFCltige Raum-ID.");
  if (!participants.includes(userId)) throw httpError(403, "Kein Zugriff auf diesen Chat.");
  const participantPrefs = await getParticipantReadReceiptPrefs(env, participants);
  const recipientReadEnabled = participantPrefs[userId] !== false;
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const state = await env.DB.prepare(
    "SELECT cleared_before FROM chat_user_state WHERE user_id = ? AND room_id = ?"
  ).bind(userId, roomId).first();
  const clearedBefore = state && state.cleared_before ? state.cleared_before : null;
  let sql = `SELECT id, sender_id FROM messages
             WHERE room_id = ? AND recipient_id = ? AND read_at IS NULL
               AND (expires_at IS NULL OR expires_at > ?)`;
  const binds = [roomId, userId, nowIso];
  if (clearedBefore) {
    sql += " AND created_at > ?";
    binds.push(clearedBefore);
  }
  const pendingRes = await env.DB.prepare(sql).bind(...binds).all();
  const pendingRows = (pendingRes && pendingRes.results || []).filter((row) => row.sender_id !== userId);
  if (!pendingRows.length) {
    return { success: true, read_receipts_enabled: recipientReadEnabled, read_at: null, groups: [] };
  }
  const allIds = pendingRows.map((row) => row.id);
  const allPlaceholders = allIds.map(() => "?").join(", ");
  await env.DB.prepare(
    `UPDATE messages SET delivered_at = COALESCE(delivered_at, ?)
     WHERE id IN (${allPlaceholders}) AND recipient_id = ? AND delivered_at IS NULL`
  ).bind(nowIso, ...allIds, userId).run();
  if (!recipientReadEnabled) {
    return { success: true, read_receipts_enabled: false, read_at: null, groups: [] };
  }
  const readableRows = pendingRows.filter((row) => participantPrefs[row.sender_id] !== false);
  if (!readableRows.length) {
    return { success: true, read_receipts_enabled: true, read_at: null, groups: [] };
  }
  const ids = readableRows.map((row) => row.id);
  const placeholders = ids.map(() => "?").join(", ");
  await env.DB.prepare(
    `UPDATE messages SET read_at = ?
     WHERE id IN (${placeholders}) AND recipient_id = ? AND read_at IS NULL`
  ).bind(nowIso, ...ids, userId).run();
  const groups = [];
  const groupsBySender = /* @__PURE__ */ new Map();
  for (const row of readableRows) {
    if (!groupsBySender.has(row.sender_id)) {
      const group = {
        room_id: roomId,
        sender_id: row.sender_id,
        recipient_id: userId,
        message_ids: [],
        read_at: nowIso,
        delivered_at: nowIso
      };
      groupsBySender.set(row.sender_id, group);
      groups.push(group);
    }
    groupsBySender.get(row.sender_id).message_ids.push(row.id);
  }
  return { success: true, read_receipts_enabled: true, read_at: nowIso, groups };
}
__name(markRoomRead, "markRoomRead");
async function markMessageViewed(env, { userId, messageId }) {
  const row = await env.DB.prepare("SELECT * FROM messages WHERE id = ?").bind(messageId).first();
  if (!row) return { success: true, already_deleted: true };
  if (row.recipient_id !== userId) throw httpError(403, "Nur der Empf\xE4nger kann diese Nachricht als angesehen markieren.");
  if (!row.view_once) throw httpError(400, "Nachricht ist nicht zum einmaligen Ansehen markiert.");
  await env.DB.prepare("DELETE FROM messages WHERE id = ?").bind(messageId).run();
  const participants = await getRoomParticipants(env, row.room_id);
  return {
    success: true,
    deleted: true,
    id: row.id,
    room_id: row.room_id,
    sender_id: row.sender_id,
    recipient_id: row.recipient_id,
    participants: participants.length ? participants : [row.sender_id, row.recipient_id].filter(Boolean)
  };
}
__name(markMessageViewed, "markMessageViewed");
async function purgeExpiredMessages(env) {
  const now = /* @__PURE__ */ new Date();
  const nowIso = now.toISOString();
  const nowMs = now.getTime();
  const oldIso = new Date(nowMs - 30 * 24 * 3600 * 1e3).toISOString();
  const expired = await env.DB.prepare("DELETE FROM messages WHERE expires_at IS NOT NULL AND expires_at <= ?").bind(nowIso).run();
  const challenges = await env.DB.prepare("DELETE FROM webauthn_challenges WHERE expires_at <= ?").bind(nowIso).run();
  let burners = { meta: { changes: 0 } };
  let rateLimits = { meta: { changes: 0 } };
  let prekeys = { meta: { changes: 0 } };
  let orphanFiles = 0;
  try {
    burners = await env.DB.prepare("UPDATE disposable_numbers SET active = 0 WHERE active = 1 AND expires_at IS NOT NULL AND expires_at <= ?").bind(nowIso).run();
  } catch (e) {
  }
  try {
    rateLimits = await env.DB.prepare("DELETE FROM rate_limits WHERE reset_at < ?").bind(nowMs - 3600 * 1e3).run();
  } catch (e) {
  }
  try {
    prekeys = await env.DB.prepare("DELETE FROM one_time_prekeys WHERE used_at IS NOT NULL AND used_at < ?").bind(oldIso).run();
  } catch (e) {
  }
  if (env.FILES && env.DB) {
    try {
      const stale = await env.DB.prepare("SELECT file_id FROM file_ownership WHERE created_at < ? LIMIT 100").bind(oldIso).all();
      for (const row of stale && stale.results || []) {
        try {
          await env.FILES.delete(row.file_id);
        } catch (e) {
        }
        await env.DB.prepare("DELETE FROM file_ownership WHERE file_id = ?").bind(row.file_id).run();
        orphanFiles++;
      }
    } catch (e) {
    }
  }
  return {
    messages_deleted: expired && expired.meta && expired.meta.changes || 0,
    challenges_deleted: challenges && challenges.meta && challenges.meta.changes || 0,
    burners_expired: burners && burners.meta && burners.meta.changes || 0,
    rate_limits_deleted: rateLimits && rateLimits.meta && rateLimits.meta.changes || 0,
    prekeys_deleted: prekeys && prekeys.meta && prekeys.meta.changes || 0,
    orphan_files_deleted: orphanFiles
  };
}
__name(purgeExpiredMessages, "purgeExpiredMessages");
async function notifyUser(env, userId, payload) {
  if (!userId || !env.REALTIME_HUB) return false;
  if (!payload || typeof payload !== "object") return false;
  try {
    const stub = env.REALTIME_HUB.get(env.REALTIME_HUB.idFromName("user:" + userId));
    const body = JSON.stringify({ payload });
    const headers = { "Content-Type": "application/json" };
    const secret = env.DO_INTERNAL_SECRET || env.AUTH_SECRET || "";
    if (secret) {
      const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
      const ts = String(Date.now());
      const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(ts + "." + body));
      let bin = "";
      for (const b of new Uint8Array(sig)) bin += String.fromCharCode(b);
      headers["X-SQUALL-TS"] = ts;
      headers["X-SQUALL-SIG"] = btoa(bin);
    }
    const res = await stub.fetch("https://realtime-hub.internal/notify", {
      method: "POST",
      headers,
      body
    });
    return res.ok;
  } catch (err) {
    console.error("notifyUser error:", err);
    return false;
  }
}
__name(notifyUser, "notifyUser");
async function broadcastToUsers(env, userIds, payload) {
  const unique = [...new Set((userIds || []).filter(Boolean))];
  const results = await Promise.all(unique.map((id) => notifyUser(env, id, payload)));
  return results.some(Boolean);
}
__name(broadcastToUsers, "broadcastToUsers");

// src/realtime-hub.js
var MAX_WS_MESSAGE_CHARS = 64 * 1024;
var WS_RATE_LIMIT = 20;
var WS_RATE_WINDOW_MS = 10 * 1e3;
var reduceProcessed = /* @__PURE__ */ new Map();
var RealtimeHub = class {
  static {
    __name(this, "RealtimeHub");
  }
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }
  broadcast(payload) {
    const text = JSON.stringify(payload);
    let delivered = 0;
    for (const ws of this.ctx.getWebSockets()) {
      try {
        if (ws.readyState === 1) {
          ws.send(text);
          delivered++;
        }
      } catch (e) {
      }
    }
    return delivered;
  }
  async verifyInternalNotify(request, rawBody) {
    const secret = this.env.DO_INTERNAL_SECRET || this.env.AUTH_SECRET || "";
    if (!secret) return true;
    const ts = request.headers.get("X-SQUALL-TS") || "";
    const sigB64 = request.headers.get("X-SQUALL-SIG") || "";
    if (!ts || !sigB64) return false;
    const tsNum = Number(ts);
    if (!Number.isFinite(tsNum) || Math.abs(Date.now() - tsNum) > 60 * 1e3) return false;
    try {
      const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
      const raw = atob(sigB64);
      const sig = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) sig[i] = raw.charCodeAt(i);
      return await crypto.subtle.verify("HMAC", key, sig, new TextEncoder().encode(ts + "." + rawBody));
    } catch (e) {
      return false;
    }
  }
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/notify" && request.method === "POST") {
      const rawBody = await request.text();
      if (!await this.verifyInternalNotify(request, rawBody)) {
        return new Response(JSON.stringify({ ok: false, error: "Forbidden" }), { status: 403, headers: { "Content-Type": "application/json" } });
      }
      let body = {};
      try {
        body = JSON.parse(rawBody);
      } catch (e) {
      }
      const payload = body && body.payload ? body.payload : body;
      let delivered = 0;
      if (payload && typeof payload === "object") {
        delivered = this.broadcast(payload);
      }
      return new Response(JSON.stringify({ ok: true, delivered }), {
        headers: { "Content-Type": "application/json" }
      });
    }
    if (url.pathname === "/ws") {
      const upgrade = (request.headers.get("Upgrade") || "").toLowerCase();
      if (upgrade !== "websocket") {
        return new Response("WebSocket-Upgrade erforderlich.", { status: 426 });
      }
      const userId = url.searchParams.get("uid") || request.headers.get("x-aegis-user-id");
      if (!userId) return new Response("Unauthorized", { status: 401 });
      const username = url.searchParams.get("uname") || request.headers.get("x-aegis-username") || "";
      const pair = new WebSocketPair();
      const client = pair[0];
      const server = pair[1];
      this.ctx.acceptWebSocket(server);
      try {
        server.serializeAttachment({ userId, username });
      } catch (e) {
      }
      return new Response(null, { status: 101, webSocket: client });
    }
    return new Response("Not found", { status: 404 });
  }
  async webSocketMessage(ws, rawMessage) {
    if (typeof rawMessage === "string" && rawMessage.length > MAX_WS_MESSAGE_CHARS) {
      try {
        ws.close(1009, "Message too big");
      } catch (e) {
      }
      return;
    }
    if (rawMessage && rawMessage.byteLength > MAX_WS_MESSAGE_CHARS) {
      try {
        ws.close(1009, "Message too big");
      } catch (e) {
      }
      return;
    }
    let data = null;
    try {
      const text = typeof rawMessage === "string" ? rawMessage : new TextDecoder().decode(rawMessage);
      data = JSON.parse(text);
    } catch (e) {
      return;
    }
    if (!data || typeof data !== "object") return;
    let attachment = {};
    try {
      attachment = ws.deserializeAttachment() || {};
    } catch (e) {
    }
    const userId = attachment.userId;
    if (!userId) {
      try {
        ws.close(4001, "Unauthorized");
      } catch (e) {
      }
      return;
    }
    const now = Date.now();
    const bucket = Math.floor(now / WS_RATE_WINDOW_MS);
    if (!attachment.rateBucket || attachment.rateBucket !== bucket) {
      attachment.rateBucket = bucket;
      attachment.rateCount = 0;
    }
    attachment.rateCount = (attachment.rateCount || 0) + 1;
    if (attachment.rateCount > WS_RATE_LIMIT) {
      try {
        ws.send(JSON.stringify({ type: "error", error: "Rate-Limit erreicht." }));
      } catch (e) {
      }
      return;
    }
    try {
      ws.serializeAttachment(attachment);
    } catch (e) {
    }
    if (data.type === "ping") {
      try {
        ws.send(JSON.stringify({ type: "pong", ts: Date.now() }));
      } catch (e) {
      }
      return;
    }
    if (data.type === "typing") {
      try {
        const peerNumber = String(data.recipient_number || "").trim();
        if (!peerNumber) return;
        const peerId = await resolveUserIdFromNumber(this.env, peerNumber);
        if (!peerId || peerId === userId) return;
        const senderRow = await this.env.DB.prepare("SELECT main_number FROM profiles WHERE id = ?").bind(userId).first();
        const roomId = await roomIdForUsers(this.env, userId, peerId);
        await notifyUser(this.env, peerId, {
          type: "typing",
          from_user_id: userId,
          from_number: senderRow ? senderRow.main_number : null,
          room_id: roomId
        });
      } catch (e) {
      }
      return;
    }
    if (data.type === "send") {
      const clientId = data.client_id || null;
      try {
        const clientKey = clientId ? `${userId}:${String(clientId).slice(0, 128)}` : null;
        if (clientKey) {
          const seen = reduceProcessed.get(clientKey);
          if (seen && seen > now - 5 * 60 * 1e3) {
            try {
              ws.send(JSON.stringify({ type: "error", client_id: clientId, error: "Doppelte Nachricht." }));
            } catch (e) {
            }
            return;
          }
          reduceProcessed.set(clientKey, now);
          if (reduceProcessed.size > 5e3) {
            for (const [k, v] of reduceProcessed) {
              if (v < now - 5 * 60 * 1e3) reduceProcessed.delete(k);
            }
          }
        }
        const recipientNumber = String(data.recipient_number || "").trim();
        if (!recipientNumber) throw new Error("recipient_number erforderlich.");
        const owned = await getOwnedNumbers(this.env, userId);
        const senderNumber = owned.includes(data.sender_number) ? data.sender_number : owned[0] || "";
        const stored = await storeEncryptedMessage(this.env, {
          senderId: userId,
          senderNumber,
          recipientNumber,
          encryptedPayload: data.encrypted_payload
        });
        const broadcastPayload = { type: "message", message: stored.message };
        await Promise.all([
          notifyUser(this.env, userId, broadcastPayload),
          notifyUser(this.env, stored.recipientId, broadcastPayload)
        ]);
        if (stored.recipientId !== userId) {
          const senderProfile = await this.env.DB.prepare(
            "SELECT display_name, username, share_profile FROM profiles WHERE id = ?"
          ).bind(userId).first();
          const isCall = data.message_type === "call" || data.type === "call";
          this.ctx.waitUntil(sendPushNotification(this.env, stored.recipientId, buildMessagePushPayload({
            senderProfile,
            senderNumber: stored.senderNumber,
            roomId: stored.roomId,
            messageId: stored.message.id,
            isCall
          })));
        }
        try {
          ws.send(JSON.stringify({ type: "sent", client_id: clientId, message: stored.message }));
        } catch (e) {
        }
      } catch (err) {
        try {
          ws.send(JSON.stringify({ type: "error", client_id: clientId, error: err.message || "Senden fehlgeschlagen." }));
        } catch (e) {
        }
      }
      return;
    }
  }
  async webSocketClose(ws, code, reason, wasClean) {
    try {
      ws.close(code && code !== 1006 ? code : 1e3, reason || "closed");
    } catch (e) {
    }
  }
  async webSocketError(ws, error) {
    try {
      ws.close(1011, "error");
    } catch (e) {
    }
  }
};

// src/worker.js
var SUPPORT_SERVICE_ID = "11111111-1111-1111-1111-111111111111";
var LINK_PREVIEW_TIMEOUT_MS = 7e3;
var GEO_LOOKUP_TIMEOUT_MS = 7e3;
var PREVIEW_MAX_BYTES = 300 * 1024;
var PRIVATE_HOST_RE = /^(localhost|127\.|0\.|10\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1?\]?$|\[?::ffff:|\[?fe80:|\[?f[cd][0-9a-f]{2}:|.*\.local$|.*\.internal$|.*\.localhost$)/i;
function isSafePublicHttpUrl(raw) {
  try {
    const u = new URL(raw);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    const host = u.hostname.toLowerCase();
    if (!host) return false;
    if (PRIVATE_HOST_RE.test(host)) return false;
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
      const parts = host.split(".").map((n) => parseInt(n, 10));
      if (parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return false;
      if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return false;
      if (parts[0] === 192 && parts[1] === 168) return false;
      if (parts[0] === 169 && parts[1] === 254) return false;
      if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return false;
    }
    return true;
  } catch (e) {
    return false;
  }
}
__name(isSafePublicHttpUrl, "isSafePublicHttpUrl");
async function fetchWithTimeout(url, options = {}, timeoutMs = 7e3) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}
__name(fetchWithTimeout, "fetchWithTimeout");
function decodeHtmlEntities(value) {
  if (!value) return "";
  return String(value).replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16))).replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10))).replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
}
__name(decodeHtmlEntities, "decodeHtmlEntities");
function extractMetaContent(html, names) {
  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re1 = new RegExp(`<meta[^>]+(?:property|name|itemprop)=["']${escaped}["'][^>]*content=["']([^"']*)["'][^>]*>`, "i");
    const m1 = html.match(re1);
    if (m1 && m1[1]) return decodeHtmlEntities(m1[1]);
    const re2 = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name|itemprop)=["']${escaped}["'][^>]*>`, "i");
    const m2 = html.match(re2);
    if (m2 && m2[1]) return decodeHtmlEntities(m2[1]);
  }
  return "";
}
__name(extractMetaContent, "extractMetaContent");
function safeDecodeURIComponent(value) {
  try {
    return decodeURIComponent(value);
  } catch (e) {
    return value;
  }
}
__name(safeDecodeURIComponent, "safeDecodeURIComponent");
async function buildLinkPreview(rawUrl) {
  if (!isSafePublicHttpUrl(rawUrl)) return { error: "Ung\xFCltige oder nicht erlaubte URL.", status: 400 };
  const urlObj = new URL(rawUrl);
  const headers = {
    "User-Agent": "Mozilla/5.0 (compatible; SQUALLPreview/1.0)",
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.6",
    "Accept-Language": "de-DE,de;q=0.9,en;q=0.6"
  };
  let res = null;
  let finalUrl = urlObj.toString();
  try {
    for (let hop = 0; hop < 5; hop++) {
      if (!isSafePublicHttpUrl(finalUrl)) return { error: "Ung\xFCltige oder nicht erlaubte URL.", status: 400 };
      res = await fetchWithTimeout(finalUrl, { redirect: "manual", headers }, LINK_PREVIEW_TIMEOUT_MS);
      if (![301, 302, 303, 307, 308].includes(res.status)) break;
      const location = res.headers.get("location");
      if (!location) return { error: "URL konnte nicht geladen werden.", status: 502 };
      finalUrl = new URL(location, finalUrl).toString();
      res = null;
    }
  } catch (e) {
    return { error: "URL konnte nicht geladen werden.", status: 502 };
  }
  if (!res) return { error: "Zu viele Weiterleitungen.", status: 502 };
  if (!res.ok) return { error: "URL antwortet mit Fehler.", status: 502 };
  const contentType = res.headers.get("content-type") || "";
  const result = {
    url: urlObj.toString(),
    final_url: finalUrl,
    site_name: urlObj.hostname.replace(/^www\./, ""),
    title: "",
    description: "",
    image: "",
    favicon: "",
    type: contentType.includes("image/") ? "image" : "website"
  };
  if (contentType.includes("image/") && isSafePublicHttpUrl(result.final_url)) {
    result.image = result.final_url;
    result.title = safeDecodeURIComponent(urlObj.pathname.split("/").pop() || urlObj.hostname);
    return { preview: result };
  }
  if (!contentType.includes("html") && !contentType.includes("xml") && !contentType.includes("text/plain")) {
    const fileName = safeDecodeURIComponent(urlObj.pathname.split("/").pop() || urlObj.hostname);
    result.title = fileName || urlObj.hostname;
    return { preview: result };
  }
  let html = "";
  try {
    const buf = await res.arrayBuffer();
    const bytes = new Uint8Array(buf.slice(0, PREVIEW_MAX_BYTES));
    html = new TextDecoder("utf-8").decode(bytes);
  } catch (e) {
    return { error: "URL-Inhalt konnte nicht gelesen werden.", status: 502 };
  }
  const rawTitleTag = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  result.title = extractMetaContent(html, ["og:title", "twitter:title", "title"]) || decodeHtmlEntities(rawTitleTag ? rawTitleTag[1] : "") || urlObj.hostname;
  result.description = extractMetaContent(html, ["og:description", "twitter:description", "description"]);
  const image = extractMetaContent(html, ["og:image", "og:image:url", "twitter:image", "twitter:image:src"]);
  if (image) {
    try {
      result.image = new URL(image, result.final_url).toString();
    } catch (e) {
      result.image = "";
    }
  }
  result.site_name = extractMetaContent(html, ["og:site_name"]) || result.site_name;
  const faviconMatch = html.match(/<link[^>]+rel=["'][^"']*icon[^"']*["'][^>]*href=["']([^"']+)["']/i);
  if (faviconMatch && faviconMatch[1]) {
    try {
      result.favicon = new URL(faviconMatch[1], result.final_url).toString();
    } catch (e) {
      result.favicon = "";
    }
  }
  if (result.title.length > 160) result.title = result.title.slice(0, 157) + "...";
  if (result.description.length > 300) result.description = result.description.slice(0, 297) + "...";
  return { preview: result };
}
__name(buildLinkPreview, "buildLinkPreview");
async function geocodeAddress(query) {
  const q = String(query || "").trim().slice(0, 240);
  if (q.length < 3) return [];
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=3&accept-language=de&q=${encodeURIComponent(q)}`;
  const res = await fetchWithTimeout(url, {
    headers: { "User-Agent": "SQUALL/3.0 (OpenStreetMap contact search)", "Accept": "application/json" }
  }, GEO_LOOKUP_TIMEOUT_MS);
  if (!res.ok) return [];
  const rows = await res.json();
  if (!Array.isArray(rows)) return [];
  return rows.map((row) => ({
    lat: parseFloat(row.lat),
    lon: parseFloat(row.lon),
    display_name: row.display_name || q,
    name: row.name || (row.display_name || q).split(",")[0] || q,
    boundingbox: Array.isArray(row.boundingbox) ? row.boundingbox : null
  })).filter((row) => Number.isFinite(row.lat) && Number.isFinite(row.lon));
}
__name(geocodeAddress, "geocodeAddress");
async function reverseGeocode(lat, lon) {
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&accept-language=de&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`;
  const res = await fetchWithTimeout(url, {
    headers: { "User-Agent": "SQUALL/3.0 (OpenStreetMap contact search)", "Accept": "application/json" }
  }, GEO_LOOKUP_TIMEOUT_MS);
  if (!res.ok) return null;
  const row = await res.json();
  if (!row || !row.display_name) return null;
  return {
    lat: parseFloat(lat),
    lon: parseFloat(lon),
    display_name: row.display_name,
    name: row.name || row.display_name.split(",")[0] || "Standort"
  };
}
__name(reverseGeocode, "reverseGeocode");
function isAllowedOrigin(request, env) {
  const origin = request.headers.get("Origin");
  if (!origin) return true;
  const url = new URL(request.url);
  const defaults = [url.origin, "https://squall.arien-dev.de", "https://localhost", "capacitor://localhost", "http://localhost"];
  const allowed = /* @__PURE__ */ new Set([...defaults, ...String(env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean)]);
  return allowed.has(origin);
}
__name(isAllowedOrigin, "isAllowedOrigin");
async function canAccessFile(env, auth, fileId) {
  try {
    const own = await env.DB.prepare("SELECT room_id, sender_id FROM file_ownership WHERE file_id = ?").bind(fileId).first();
    if (!own) return true;
    if (own.sender_id === auth.user.id) return true;
    if (own.room_id) {
      const participants = await getRoomParticipants(env, own.room_id);
      return participants.includes(auth.user.id);
    }
    return false;
  } catch (e) {
    return false;
  }
}
__name(canAccessFile, "canAccessFile");
async function verifyWsAuth(request, env, url) {
  const ticket = url.searchParams.get("ticket");
  if (ticket) {
    const row2 = await env.DB.prepare("SELECT * FROM ws_tickets WHERE id = ?").bind(ticket).first();
    if (!row2) return null;
    if (row2.used_at || new Date(row2.expires_at) <= /* @__PURE__ */ new Date()) return null;
    await env.DB.prepare("UPDATE ws_tickets SET used_at = ? WHERE id = ?").bind((/* @__PURE__ */ new Date()).toISOString(), ticket).run();
    const profile = await env.DB.prepare("SELECT * FROM profiles WHERE id = ?").bind(row2.user_id).first();
    if (!profile || profile.is_disabled) return null;
    return { id: profile.id, username: profile.username, tv: Number(profile.token_version || 0) };
  }
  const token = getBearerToken(request) || url.searchParams.get("token");
  const auth = await verifyToken(env, token);
  if (!auth) return null;
  const row = await env.DB.prepare("SELECT * FROM profiles WHERE id = ?").bind(auth.id).first();
  if (!row || row.is_disabled) return null;
  if (Number(row.token_version || 0) !== auth.tv) return null;
  return { id: row.id, username: row.username, tv: auth.tv };
}
__name(verifyWsAuth, "verifyWsAuth");
async function handleWebSocket(request, env, url) {
  if ((request.headers.get("Upgrade") || "").toLowerCase() !== "websocket") {
    return errorResponse("WebSocket-Upgrade erforderlich.", 426);
  }
  if (!env.REALTIME_HUB) {
    return errorResponse("Durable-Object-Bindung REALTIME_HUB fehlt.", 500);
  }
  if (!isAllowedOrigin(request, env)) {
    return errorResponse("Origin nicht erlaubt.", 403);
  }
  const auth = await verifyWsAuth(request, env, url);
  if (!auth) return errorResponse("Nicht autorisiert. G\xFCltiges Token/Ticket erforderlich.", 401);
  const profile = await env.DB.prepare("SELECT * FROM profiles WHERE id = ?").bind(auth.id).first();
  if (!profile) return errorResponse("Profil nicht gefunden.", 404);
  if (profile.is_disabled) return errorResponse("Dein Konto ist derzeit deaktiviert.", 403);
  const stub = env.REALTIME_HUB.get(env.REALTIME_HUB.idFromName("user:" + auth.id));
  const doUrl = new URL("https://realtime-hub.internal/ws");
  doUrl.searchParams.set("uid", auth.id);
  doUrl.searchParams.set("uname", profile.username || "");
  const forwarded = new Request(doUrl.toString(), { method: "GET", headers: request.headers });
  return stub.fetch(forwarded);
}
__name(handleWebSocket, "handleWebSocket");
async function handleApi(request, env, ctx, url) {
  const pathname = url.pathname;
  const method = request.method;
  if (pathname === "/api/health" && method === "GET") {
    return jsonResponse({
      status: "ok",
      backend: "cloudflare-d1",
      realtime: "durable-objects",
      e2ee: "client-aes-gcm-256",
      message: "Cloudflare D1/Durable Objects/R2 backend configured properly."
    });
  }
  if (pathname === "/api/settings/public" && method === "GET") {
    const settings = await getSettingsMap(env);
    const require_invite_code = !!(settings.require_invite_code && settings.require_invite_code.enabled);
    const banner_config = settings.banner_config || { enabled: false, text: "", type: "info", location: "global" };
    const maintenance_mode = settings.maintenance_mode || { enabled: false, message: "Plattform befindet sich derzeit im Wartungsmodus." };
    return jsonResponse({
      require_invite_code,
      banner_config,
      maintenance_mode,
      vapidPublicKey: env.VAPID_PUBLIC_KEY || null
    });
  }
  if (pathname === "/api/invite/verify" && method === "POST") {
    const body = await readJsonBody(request);
    const { code } = body;
    if (!code || typeof code !== "string") return errorResponse("Code ist erforderlich.", 400);
    const cleanCode = code.trim().toUpperCase();
    const invite = await env.DB.prepare("SELECT * FROM invite_codes WHERE code = ?").bind(cleanCode).first();
    if (!invite) return jsonResponse({ valid: false, error: "Ung\xFCltiger Einladungscode." }, 400);
    if (!invite.is_active || invite.used_count >= invite.max_uses) {
      return jsonResponse({ valid: false, error: "Einladungscode ist abgelaufen oder wurde bereits zu oft verwendet." }, 400);
    }
    return jsonResponse({ valid: true, message: "Einladungscode erfolgreich verifiziert!" });
  }
  if (pathname === "/api/push/subscribe") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. G\xFCltiges Token erforderlich.", 401);
    if (method === "POST") {
      const body = await readJsonBody(request);
      const subscription = body.subscription || body;
      if (!subscription || !subscription.endpoint) return errorResponse("Ung\xFCltige Subscription-Daten.", 400);
      const nowIso = (/* @__PURE__ */ new Date()).toISOString();
      await env.DB.prepare(
        `INSERT INTO push_subscriptions (user_id, subscription, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET subscription = excluded.subscription, updated_at = excluded.updated_at`
      ).bind(auth.user.id, JSON.stringify(subscription), nowIso).run();
      return jsonResponse({ success: true, user_id: auth.user.id, subscription, updated_at: nowIso });
    }
    if (method === "DELETE") {
      await env.DB.prepare("DELETE FROM push_subscriptions WHERE user_id = ?").bind(auth.user.id).run();
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
  }
  if (pathname === "/api/push/fcm") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. G\xFCltiges Token erforderlich.", 401);
    if (method === "POST") {
      const body = await readJsonBody(request);
      const token = typeof body.token === "string" ? body.token.trim() : "";
      const platform = typeof body.platform === "string" && body.platform.trim() ? body.platform.trim().slice(0, 32) : "android";
      if (!token || token.length < 20 || token.length > 4096) return errorResponse("Ung\xFCltiger FCM-Token.", 400);
      const nowIso = (/* @__PURE__ */ new Date()).toISOString();
      await env.DB.prepare(
        `INSERT INTO fcm_tokens (token, user_id, platform, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(token) DO UPDATE SET user_id = excluded.user_id, platform = excluded.platform, updated_at = excluded.updated_at`
      ).bind(token, auth.user.id, platform, nowIso).run();
      await env.DB.prepare(
        `DELETE FROM fcm_tokens WHERE user_id = ? AND token NOT IN (
           SELECT token FROM fcm_tokens WHERE user_id = ? ORDER BY updated_at DESC LIMIT 10
         )`
      ).bind(auth.user.id, auth.user.id).run();
      return jsonResponse({ success: true, fcmConfigured: !!env.FIREBASE_SERVICE_ACCOUNT, updated_at: nowIso });
    }
    if (method === "DELETE") {
      let token = url.searchParams.get("token") || "";
      if (!token) {
        try {
          const body = await readJsonBody(request);
          token = typeof body.token === "string" ? body.token.trim() : "";
        } catch (e) {
        }
      }
      if (!token) return errorResponse("token erforderlich.", 400);
      await env.DB.prepare("DELETE FROM fcm_tokens WHERE token = ? AND user_id = ?").bind(token, auth.user.id).run();
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
  }
  if (pathname === "/api/admin/settings") {
    const adminCtx = await verifyAdminToken(env, getBearerToken(request));
    if (!adminCtx) return errorResponse("Zugriff verweigert. Admin-Rechte erforderlich.", 403);
    if (method === "GET") {
      const res = await env.DB.prepare("SELECT key, value FROM system_settings").all();
      const data = (res && res.results || []).map((item) => {
        let value = item.value;
        try {
          value = JSON.parse(item.value);
        } catch (e) {
        }
        return { key: item.key, value };
      });
      return jsonResponse(data);
    }
    if (method === "POST") {
      const body = await readJsonBody(request);
      const { key, value } = body;
      if (!key || value === void 0) return errorResponse("key und value erforderlich.", 400);
      await env.DB.prepare(
        `INSERT INTO system_settings (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`
      ).bind(key, JSON.stringify(value)).run();
      await auditLog(env, adminCtx.user.id, "settings_update", String(key).slice(0, 100), null);
      return jsonResponse([{ key, value }]);
    }
  }
  if (pathname === "/api/admin/support/tickets") {
    const adminCtx = await verifyRoleToken(env, getBearerToken(request), ["support", "admin", "owner"]);
    if (!adminCtx) return errorResponse("Zugriff verweigert. Support-/Admin-Rechte erforderlich.", 403);
    if (method === "GET") {
      const res = await env.DB.prepare(
        `SELECT id, user_id, ticket_ref, message, subject, category, ciphertext, iv, status, ticket_status, created_at, updated_at
         FROM support_tickets ORDER BY updated_at DESC`
      ).all();
      return jsonResponse(res && res.results || []);
    }
    if (method === "PATCH" || method === "POST") {
      const body = await readJsonBody(request);
      const { ticket_id, ticket_ref, status, reply_message } = body;
      let ticketById = null;
      if (ticket_id) {
        ticketById = await env.DB.prepare("SELECT * FROM support_tickets WHERE id = ?").bind(String(ticket_id)).first();
      } else if (ticket_ref) {
        ticketById = await env.DB.prepare("SELECT * FROM support_tickets WHERE ticket_ref = ?").bind(String(ticket_ref)).first();
      }
      if (!ticketById) return errorResponse("ticket_id oder ticket_ref erforderlich.", 400);
      const updateStatus = status || "in_progress";
      const nowIso = (/* @__PURE__ */ new Date()).toISOString();
      await env.DB.prepare("UPDATE support_tickets SET status = ?, ticket_status = ?, updated_at = ? WHERE id = ?").bind(updateStatus, updateStatus, nowIso, ticketById.id).run();
      if (reply_message && typeof reply_message === "string") {
        if (ticketById.user_id) {
          ctx.waitUntil(sendPushNotification(env, ticketById.user_id, {
            title: "SQUALL Support",
            body: "Neue Support-Antwort erhalten",
            type: "message"
          }));
        }
      }
      await auditLog(env, adminCtx.user.id, "support_ticket_update", ticketById.id, { status: updateStatus });
      const ticket = await env.DB.prepare(
        `SELECT id, user_id, ticket_ref, message, subject, category, ciphertext, iv, status, ticket_status, created_at, updated_at
         FROM support_tickets WHERE id = ?`
      ).bind(ticketById.id).first();
      return jsonResponse({ success: true, data: ticket });
    }
  }
  if (pathname === "/api/admin/invites") {
    const adminCtx = await verifyAdminToken(env, getBearerToken(request));
    if (!adminCtx) return errorResponse("Zugriff verweigert. Admin-Rechte erforderlich.", 403);
    if (method === "GET") {
      const res = await env.DB.prepare("SELECT * FROM invite_codes ORDER BY created_at DESC").all();
      return jsonResponse((res && res.results || []).map((row) => normalizeBooleanFields(row, ["is_active"])));
    }
    if (method === "POST") {
      const body = await readJsonBody(request);
      const { max_uses, code: customCode } = body;
      const code = customCode ? customCode.trim().toUpperCase() : "SQUALL-" + Math.random().toString(36).substring(2, 8).toUpperCase();
      const maxUsesNum = typeof max_uses === "number" && max_uses > 0 ? max_uses : 1;
      const nowIso = (/* @__PURE__ */ new Date()).toISOString();
      try {
        await env.DB.prepare("INSERT INTO invite_codes (code, created_by, max_uses, used_count, is_active, created_at) VALUES (?, ?, ?, 0, 1, ?)").bind(code, adminCtx.user.id, maxUsesNum, nowIso).run();
      } catch (e) {
        return errorResponse("Einladungscode existiert bereits.", 409);
      }
      const created = await env.DB.prepare("SELECT * FROM invite_codes WHERE code = ?").bind(code).first();
      await auditLog(env, adminCtx.user.id, "invite_create", code, { max_uses: maxUsesNum });
      return jsonResponse([normalizeBooleanFields(created, ["is_active"])]);
    }
    if (method === "DELETE") {
      const codeToDelete = url.searchParams.get("code");
      if (!codeToDelete) return errorResponse("code Parameter erforderlich.", 400);
      await env.DB.prepare("DELETE FROM invite_codes WHERE code = ?").bind(codeToDelete).run();
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
  }
  if (pathname === "/api/admin/stats" && method === "GET") {
    const adminCtx = await verifyAdminToken(env, getBearerToken(request));
    if (!adminCtx) return errorResponse("Zugriff verweigert. Admin-Rechte erforderlich.", 403);
    const countRows = await env.DB.batch([
      env.DB.prepare("SELECT COUNT(*) AS c FROM profiles"),
      env.DB.prepare("SELECT COUNT(*) AS c FROM disposable_numbers"),
      env.DB.prepare("SELECT COUNT(*) AS c FROM messages")
    ]);
    const getCount = /* @__PURE__ */ __name((result) => {
      const row = result && result.results && result.results[0];
      return row ? Number(row.c) || 0 : 0;
    }, "getCount");
    let storageCount = 0;
    let storageSizeBytes = 0;
    if (env.FILES) {
      try {
        let cursor;
        do {
          const listRes = await env.FILES.list({ limit: 1e3, cursor });
          const objects = listRes.objects || [];
          storageCount += objects.length;
          for (const obj of objects) storageSizeBytes += obj.size || 0;
          cursor = listRes.truncated ? listRes.cursor : void 0;
        } while (cursor);
      } catch (e) {
      }
    }
    return jsonResponse({
      activeUsers: getCount(countRows[0]),
      burnerNumbers: getCount(countRows[1]),
      messageCount: getCount(countRows[2]),
      storageCount,
      storageSizeBytes
    });
  }
  if (pathname === "/api/admin/users" && method === "GET") {
    const adminCtx = await verifyAdminToken(env, getBearerToken(request));
    if (!adminCtx) return errorResponse("Zugriff verweigert. Admin-Rechte erforderlich.", 403);
    const res = await env.DB.prepare("SELECT id, username, main_number, is_disabled, is_admin, created_at FROM profiles ORDER BY created_at DESC").all();
    return jsonResponse((res && res.results || []).map((row) => normalizeBooleanFields(row, ["is_disabled", "is_admin"])));
  }
  if (pathname === "/api/admin/users/toggle-freeze" && method === "POST") {
    const adminCtx = await verifyAdminToken(env, getBearerToken(request));
    if (!adminCtx) return errorResponse("Zugriff verweigert. Admin-Rechte erforderlich.", 403);
    const body = await readJsonBody(request);
    const { user_id, is_disabled } = body;
    if (!user_id || is_disabled === void 0) return errorResponse("user_id und is_disabled erforderlich.", 400);
    const targetDisabledState = is_disabled === true || is_disabled === "true" || is_disabled === 1 ? 1 : 0;
    await env.DB.prepare("UPDATE profiles SET is_disabled = ?, token_version = token_version + 1 WHERE id = ?").bind(targetDisabledState, user_id).run();
    await auditLog(env, adminCtx.user.id, targetDisabledState ? "user_freeze" : "user_unfreeze", user_id, null);
    if (targetDisabledState) await broadcastToUsers(env, [user_id], { type: "session_revoked" });
    const updated = await env.DB.prepare("SELECT * FROM profiles WHERE id = ?").bind(user_id).first();
    return jsonResponse([normalizeProfile(updated)]);
  }
  if (pathname === "/api/auth/register" && method === "POST") {
    const body = await readJsonBody(request);
    const { username, password, main_number, encrypted_private_key, public_key, invite_code } = body;
    if (!username || !password || !main_number || !encrypted_private_key || !public_key) {
      return errorResponse("Fehlende Felder f\xFCr Registrierung.", 400);
    }
    if (typeof username !== "string" || typeof password !== "string" || typeof main_number !== "string") {
      return errorResponse("Ung\xFCltige Registrierungsdaten.", 400);
    }
    if (username.length < 3 || username.length > 30 || !/^[A-Za-z0-9_.-]+$/.test(username)) {
      return errorResponse("Nutzername muss 3 bis 30 Zeichen lang sein (erlaubt: Buchstaben, Zahlen, _ . -).", 400);
    }
    if (!/^\d{8}$/.test(main_number)) {
      return errorResponse("Die Haupt-ID muss aus genau 8 Ziffern bestehen.", 400);
    }
    const rl = await checkRateLimit(env, `register:${getClientIp(request)}`, 10, 3600);
    if (!rl.allowed) return jsonResponse({ error: "Zu viele Registrierungsversuche. Bitte sp\xE4ter erneut versuchen." }, 429, { "Retry-After": String(rl.retryAfter) });
    const adminCtx = await verifyAdminToken(env, getBearerToken(request));
    const createdByAdmin = !!adminCtx;
    const valRes = validateUsername(username);
    if (!valRes.valid) return errorResponse(valRes.error, 400);
    const settings = await getSettingsMap(env);
    const requireInvite = !!(settings.require_invite_code && settings.require_invite_code.enabled);
    const isMaintenance = !!(settings.maintenance_mode && settings.maintenance_mode.enabled);
    if (isMaintenance) {
      return errorResponse("Plattform befindet sich derzeit im Wartungsmodus. Registrierungen sind vor\xFCbergehend deaktiviert.", 503);
    }
    let verifiedInviteRecord = null;
    if (requireInvite || invite_code) {
      if (!invite_code) return errorResponse("Einladungscode erforderlich.", 400);
      const cleanCode = String(invite_code).trim().toUpperCase();
      const invite = await env.DB.prepare("SELECT * FROM invite_codes WHERE code = ?").bind(cleanCode).first();
      if (!invite || !invite.is_active || invite.used_count >= invite.max_uses) {
        return errorResponse("Ung\xFCltiger oder abgelaufener Einladungscode.", 400);
      }
      verifiedInviteRecord = invite;
    }
    const existingUser = await env.DB.prepare("SELECT id FROM users WHERE lower(username) = lower(?)").bind(username).first();
    if (existingUser) return errorResponse("Nutzername ist bereits vergeben.", 409);
    const existingNumber = await env.DB.prepare("SELECT id FROM profiles WHERE main_number = ?").bind(main_number).first();
    if (existingNumber) return errorResponse("Diese Haupt-ID ist bereits vergeben.", 409);
    const userId = crypto.randomUUID();
    const passwordHash = await hashPassword(password);
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const allowedRole = createdByAdmin && ["user", "support", "admin"].includes(body.role) ? body.role : "user";
    const userRole = allowedRole;
    const userIsAdmin = userRole === "admin";
    try {
      await env.DB.batch([
        env.DB.prepare("INSERT INTO users (id, username, password_hash, created_at) VALUES (?, ?, ?, ?)").bind(userId, username, passwordHash, nowIso),
        env.DB.prepare(
          `INSERT INTO profiles (id, username, main_number, encrypted_private_key, public_key, is_disabled, is_admin, role, created_at)
           VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)`
        ).bind(userId, username, main_number, encrypted_private_key, public_key, userIsAdmin ? 1 : 0, userRole, nowIso)
      ]);
    } catch (e) {
      return errorResponse("Profil konnte nicht angelegt werden. Nutzername oder ID ist bereits vergeben.", 409);
    }
    if (verifiedInviteRecord) {
      await env.DB.prepare(
        `UPDATE invite_codes
         SET used_count = used_count + 1,
             is_active = CASE WHEN used_count + 1 >= max_uses THEN 0 ELSE 1 END
         WHERE code = ?`
      ).bind(verifiedInviteRecord.code).run();
    }
    const profileRow = await env.DB.prepare("SELECT * FROM profiles WHERE id = ?").bind(userId).first();
    const accessToken = await signToken(env, { id: userId, username, token_version: 0 });
    return jsonResponse({
      user: { id: userId, username, main_number },
      profile: normalizeProfile(profileRow),
      access_token: accessToken
    });
  }
  if (pathname === "/api/auth/login" && method === "POST") {
    const body = await readJsonBody(request);
    const { identifier, password } = body;
    if (!identifier || !password) return errorResponse("Nutzername/ID und Passwort erforderlich.", 400);
    const loginRate = await checkRateLimit(env, `login:${getClientIp(request)}:${String(identifier).slice(0, 64).toLowerCase()}`, 20, 600);
    if (!loginRate.allowed) return jsonResponse({ error: "Zu viele Anmeldeversuche. Bitte sp\xE4ter erneut versuchen." }, 429, { "Retry-After": String(loginRate.retryAfter) });
    const settings = await getSettingsMap(env);
    const isMaintenance = !!(settings.maintenance_mode && settings.maintenance_mode.enabled);
    if (isMaintenance) {
      let checkProfile = null;
      if (/^\d{8}$/.test(identifier)) {
        checkProfile = await env.DB.prepare("SELECT is_admin FROM profiles WHERE main_number = ?").bind(identifier).first();
      } else {
        checkProfile = await env.DB.prepare("SELECT is_admin FROM profiles WHERE lower(username) = lower(?)").bind(identifier).first();
      }
      if (!checkProfile || !checkProfile.is_admin) {
        return errorResponse("Plattform befindet sich derzeit im Wartungsmodus. Anmeldungen sind nur f\xFCr Administratoren gestattet.", 503);
      }
    }
    let resolvedUsername = identifier;
    if (/^\d{8}$/.test(identifier)) {
      const profList = await env.DB.prepare("SELECT username, is_disabled FROM profiles WHERE main_number = ?").bind(identifier).first();
      if (!profList) return errorResponse("Anmeldung fehlgeschlagen. Bitte Zugangsdaten pr\xFCfen.", 400);
      if (profList.is_disabled) {
        return errorResponse("Dein Konto ist derzeit deaktiviert.", 403);
      }
      resolvedUsername = profList.username;
    }
    const userRow = await env.DB.prepare("SELECT * FROM users WHERE lower(username) = lower(?)").bind(resolvedUsername).first();
    if (!userRow) return errorResponse("Anmeldung fehlgeschlagen. Bitte Zugangsdaten pr\xFCfen.", 400);
    const passwordOk = await verifyPassword(password, userRow.password_hash);
    if (!passwordOk) return errorResponse("Anmeldung fehlgeschlagen. Bitte Zugangsdaten pr\xFCfen.", 400);
    if (isLegacyPasswordHash(userRow.password_hash)) {
      try {
        const rehashed = await hashPassword(password);
        await env.DB.prepare("UPDATE users SET password_hash = ? WHERE id = ?").bind(rehashed, userRow.id).run();
      } catch (e) {
      }
    }
    const profileRow = await env.DB.prepare("SELECT * FROM profiles WHERE id = ?").bind(userRow.id).first();
    if (!profileRow) return errorResponse("Nutzerprofil nicht gefunden.", 404);
    const profile = normalizeProfile(profileRow);
    if (profile.is_disabled) {
      return errorResponse("Dein Konto ist derzeit deaktiviert.", 403);
    }
    const accessToken = await signToken(env, { id: userRow.id, username: profile.username, token_version: profile.token_version || 0 });
    return jsonResponse({
      user: { id: userRow.id, username: profile.username, main_number: profile.main_number },
      profile,
      access_token: accessToken
    });
  }
  if (pathname === "/api/auth/deactivate" && method === "POST") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. G\xFCltiges Token erforderlich.", 401);
    const body = await readJsonBody(request);
    if (!body.user_id || auth.user.id !== body.user_id) return errorResponse("Keine Berechtigung f\xFCr diese Aktion.", 403);
    const result = await env.DB.prepare("UPDATE profiles SET is_disabled = 1, token_version = token_version + 1 WHERE id = ?").bind(body.user_id).run();
    if (!result || !result.success) return errorResponse("Konto konnte nicht deaktiviert werden.", 500);
    await broadcastToUsers(env, [body.user_id], { type: "session_revoked" });
    return jsonResponse({ success: true, message: "Konto erfolgreich deaktiviert." });
  }
  if (pathname === "/api/auth/delete-account" && (method === "POST" || method === "DELETE")) {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. G\xFCltiges Token erforderlich.", 401);
    const body = await readJsonBody(request);
    if (!body.user_id || auth.user.id !== body.user_id) return errorResponse("Keine Berechtigung f\xFCr diese Aktion.", 403);
    const userId = body.user_id;
    if (env.FILES) {
      try {
        const ownedFiles = await env.DB.prepare("SELECT file_id FROM file_ownership WHERE sender_id = ?").bind(userId).all();
        for (const f of ownedFiles && ownedFiles.results || []) {
          try {
            await env.FILES.delete(f.file_id);
          } catch (e) {
          }
        }
      } catch (e) {
      }
      try {
        const prof = await env.DB.prepare("SELECT avatar_file_id FROM profiles WHERE id = ?").bind(userId).first();
        if (prof && prof.avatar_file_id) await env.FILES.delete(prof.avatar_file_id);
      } catch (e) {
      }
    }
    await env.DB.batch([
      env.DB.prepare("DELETE FROM messages WHERE sender_id = ? OR recipient_id = ?").bind(userId, userId),
      env.DB.prepare("DELETE FROM chat_user_state WHERE user_id = ?").bind(userId),
      env.DB.prepare("DELETE FROM chat_participants WHERE user_id = ?").bind(userId),
      env.DB.prepare("DELETE FROM push_subscriptions WHERE user_id = ?").bind(userId),
      env.DB.prepare("DELETE FROM fcm_tokens WHERE user_id = ?").bind(userId),
      env.DB.prepare("DELETE FROM user_contacts WHERE user_id = ?").bind(userId),
      env.DB.prepare("DELETE FROM disposable_numbers WHERE user_id = ?").bind(userId),
      env.DB.prepare("DELETE FROM support_tickets WHERE user_id = ?").bind(userId),
      env.DB.prepare("DELETE FROM passkeys WHERE user_id = ?").bind(userId),
      env.DB.prepare("DELETE FROM webauthn_challenges WHERE user_id = ?").bind(userId),
      env.DB.prepare("DELETE FROM ws_tickets WHERE user_id = ?").bind(userId),
      env.DB.prepare("DELETE FROM key_bundles WHERE user_id = ?").bind(userId),
      env.DB.prepare("DELETE FROM one_time_prekeys WHERE user_id = ?").bind(userId),
      env.DB.prepare("DELETE FROM ratchet_sessions WHERE user_id = ? OR peer_user_id = ?").bind(userId, userId),
      env.DB.prepare("DELETE FROM file_ownership WHERE sender_id = ?").bind(userId),
      env.DB.prepare("DELETE FROM profiles WHERE id = ?").bind(userId),
      env.DB.prepare("DELETE FROM users WHERE id = ?").bind(userId)
    ]);
    return jsonResponse({ success: true, message: "Konto unwiderruflich gel\xF6scht." });
  }
  if (pathname.startsWith("/api/passkeys")) {
    return errorResponse("Passkeys sind vor\xFCbergehend deaktiviert. Bitte nutze Passwort-Anmeldung.", 410);
  }
  if (pathname === "/api/support-route" && method === "POST") {
    return errorResponse("Support l\xE4uft ausschlie\xDFlich \xFCber /api/support/tickets.", 410);
  }
  if (pathname === "/api/support/tickets") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. G\xFCltiges Token erforderlich.", 401);
    if (method === "GET") {
      const res = await env.DB.prepare(
        `SELECT id, ticket_ref, category, subject, ciphertext, iv, message, status, ticket_status, created_at, updated_at
         FROM support_tickets WHERE user_id = ? ORDER BY updated_at DESC`
      ).bind(auth.user.id).all();
      return jsonResponse(res && res.results || []);
    }
    if (method === "POST") {
      const srl = await checkRateLimit(env, `support:${auth.user.id}`, 20, 3600);
      if (!srl.allowed) return jsonResponse({ error: "Zu viele Support-Anfragen. Bitte sp\xE4ter erneut versuchen." }, 429, { "Retry-After": String(srl.retryAfter) });
      const body = await readJsonBody(request);
      const category = (body.category || "Allgemein").toString().trim().slice(0, 40);
      const ticketId = crypto.randomUUID();
      const ticketRef = generateTicketRef();
      const nowIso = (/* @__PURE__ */ new Date()).toISOString();
      let ciphertext = null;
      let iv = null;
      let subject = null;
      let plaintextMessage = null;
      if (body.encrypted_payload) {
        let envObj = body.encrypted_payload;
        if (typeof envObj === "string") {
          try {
            envObj = JSON.parse(envObj);
          } catch (e) {
            envObj = null;
          }
        }
        if (!envObj || typeof envObj.ivB64 !== "string" || typeof envObj.ciphertextB64 !== "string") {
          return errorResponse("Ung\xFCltige verschl\xFCsselte Ticket-Nutzlast.", 400);
        }
        ciphertext = envObj.ciphertextB64;
        iv = envObj.ivB64;
        subject = (body.subject || "").toString().trim().slice(0, 120) || null;
      } else {
        const subjectLegacy = (body.subject || "").toString().trim().slice(0, 120);
        const messageLegacy = (body.message || "").toString().trim();
        if (!subjectLegacy || !messageLegacy) return errorResponse("Verschl\xFCsselte Ticket-Nutzlast oder Betreff/Nachricht erforderlich.", 400);
        if (messageLegacy.length > 5e3) return errorResponse("Die Nachricht darf maximal 5000 Zeichen lang sein.", 400);
        subject = subjectLegacy;
        plaintextMessage = `[${category}] ${subjectLegacy}

${messageLegacy}`;
      }
      await env.DB.prepare(
        `INSERT INTO support_tickets
          (id, user_id, user_number, message, subject, category, ciphertext, iv, ticket_ref, status, ticket_status, created_at, updated_at)
         VALUES (?, ?, '', ?, ?, ?, ?, ?, ?, 'open', 'open', ?, ?)`
      ).bind(ticketId, auth.user.id, plaintextMessage, subject, category, ciphertext, iv, ticketRef, nowIso, nowIso).run();
      const ticket = await env.DB.prepare(
        `SELECT id, ticket_ref, category, subject, ciphertext, iv, message, status, ticket_status, created_at, updated_at FROM support_tickets WHERE id = ?`
      ).bind(ticketId).first();
      return jsonResponse({ success: true, ticket }, 201);
    }
  }
  if (pathname === "/api/turn-credentials" && method === "GET") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. G\xFCltiges Token erforderlich.", 401);
    const trl = await checkRateLimit(env, `turn:${auth.user.id}`, 60, 3600);
    if (!trl.allowed) return jsonResponse({ error: "Zu viele Anfragen." }, 429, { "Retry-After": String(trl.retryAfter) });
    const iceServers = [];
    const stunUrls = String(env.STUN_URLS || (env.STUN_URL ? env.STUN_URL : "")).split(",").map((s) => s.trim()).filter(Boolean);
    if (stunUrls.length) iceServers.push({ urls: stunUrls });
    if (env.TURN_SECRET) {
      const ttl = 600;
      const username = `${Math.floor(Date.now() / 1e3) + ttl}:${auth.user.id}`;
      const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.TURN_SECRET), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
      const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(username));
      let bin = "";
      for (const b of new Uint8Array(sig)) bin += String.fromCharCode(b);
      const credential = btoa(bin);
      const turnUrls = String(env.TURN_URLS || "turn:turn.squall.arien-dev.de:3478?transport=udp,turns:turn.squall.arien-dev.de:5349?transport=tcp").split(",").map((s) => s.trim()).filter(Boolean);
      iceServers.push({ urls: turnUrls, username, credential });
    }
    return jsonResponse({ iceServers, ttl: 600, relayRecommended: !!env.TURN_SECRET });
  }
  if (pathname === "/api/ws-ticket" && method === "POST") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. G\xFCltiges Token erforderlich.", 401);
    const ticket = uint8ArrayToBase64Url(crypto.getRandomValues(new Uint8Array(32)));
    const expiresAt = new Date(Date.now() + 60 * 1e3).toISOString();
    await env.DB.prepare("INSERT INTO ws_tickets (id, user_id, expires_at) VALUES (?, ?, ?)").bind(ticket, auth.user.id, expiresAt).run();
    return jsonResponse({ ticket, expires_at: expiresAt });
  }
  if (pathname === "/api/profiles/resolve" && method === "GET") {
    const rawSearch = url.searchParams.get("number") || url.searchParams.get("username") || url.searchParams.get("id");
    if (!rawSearch) return errorResponse("Nummer oder Nutzername erforderlich.", 400);
    const rrl = await checkRateLimit(env, `resolve:${getClientIp(request)}`, 120, 60);
    if (!rrl.allowed) return jsonResponse({ error: "Zu viele Anfragen." }, 429, { "Retry-After": String(rrl.retryAfter) });
    const cleanSearch = rawSearch.trim();
    if (cleanSearch === "111111" || cleanSearch === "11111111" || cleanSearch === "000000" || cleanSearch === "00000000" || cleanSearch.toLowerCase() === "support") {
      const supp = await env.DB.prepare("SELECT id, public_key, display_name, avatar_file_id, share_profile, username, bio FROM profiles WHERE main_number = ?").bind("11111111").first();
      const suppKey = supp && supp.public_key && supp.public_key.length > 10 ? supp.public_key : env.SUPPORT_PUBLIC_KEY || null;
      return jsonResponse({
        number: "11111111",
        username: supp && supp.username || "support",
        public_key: suppKey,
        display_name: supp && supp.display_name || "Offizieller Support",
        avatar_url: supp && supp.avatar_file_id ? `/api/avatars/${supp.id}` : null,
        bio: supp && supp.bio || "",
        share_profile: true,
        isSupport: true,
        is_disabled: false,
        isBurner: false
      });
    }
    let profile = null;
    if (/^\d{8}$/.test(cleanSearch)) {
      profile = await env.DB.prepare("SELECT id, public_key, display_name, avatar_file_id, share_profile, is_disabled, username, main_number, bio FROM profiles WHERE main_number = ?").bind(cleanSearch).first();
    } else {
      profile = await env.DB.prepare("SELECT id, public_key, display_name, avatar_file_id, share_profile, is_disabled, username, main_number, bio FROM profiles WHERE lower(username) = lower(?)").bind(cleanSearch).first();
    }
    if (profile) {
      const isProfDisabled = !!profile.is_disabled;
      if (isProfDisabled) return errorResponse("Dieses Konto ist deaktiviert.", 403);
      const isShared = profile.share_profile !== 0 && profile.share_profile !== false;
      return jsonResponse({
        number: profile.main_number,
        username: profile.username,
        public_key: profile.public_key,
        display_name: isShared ? profile.display_name || null : null,
        avatar_url: isShared && profile.avatar_file_id ? `/api/avatars/${profile.id}` : null,
        bio: isShared ? profile.bio || "" : "",
        share_profile: isShared,
        isBurner: false
      });
    }
    const burner = await env.DB.prepare(
      `SELECT d.user_id, d.expires_at, p.id, p.public_key, p.display_name, p.avatar_file_id, p.share_profile, p.is_disabled, p.username, p.bio
       FROM disposable_numbers d JOIN profiles p ON p.id = d.user_id
       WHERE d.burner_number = ? AND d.active = 1`
    ).bind(cleanSearch).first();
    if (burner) {
      if (burner.expires_at && new Date(burner.expires_at) <= /* @__PURE__ */ new Date()) {
        return errorResponse("Diese Einweg-Nummer ist abgelaufen.", 410);
      }
      if (burner.is_disabled) return errorResponse("Inhaber-Konto ist deaktiviert.", 403);
      if (burner.public_key) {
        const isShared = burner.share_profile !== 0 && burner.share_profile !== false;
        return jsonResponse({
          number: cleanSearch,
          username: burner.username,
          public_key: burner.public_key,
          display_name: isShared ? burner.display_name || null : null,
          avatar_url: isShared && burner.avatar_file_id ? `/api/avatars/${burner.id}` : null,
          bio: isShared ? burner.bio || "" : "",
          share_profile: isShared,
          isBurner: true
        });
      }
    }
    return errorResponse("Nummer nicht gefunden oder inaktiv.", 404);
  }
  if (pathname === "/api/profiles/update" && (method === "PATCH" || method === "POST")) {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. G\xFCltiges Token erforderlich.", 401);
    const body = await readJsonBody(request);
    const sets = [];
    const values = [];
    if (body.display_name !== void 0) {
      sets.push("display_name = ?");
      values.push(String(body.display_name).slice(0, 60));
    }
    if (body.avatar_url !== void 0) {
      const av = String(body.avatar_url || "").trim();
      if (av) return errorResponse("Externe Avatar-URLs sind nicht erlaubt. Bitte lade ein Bild \xFCber /api/avatar hoch.", 400);
      sets.push("avatar_url = NULL");
    }
    if (body.bio !== void 0) {
      sets.push("bio = ?");
      values.push(String(body.bio).slice(0, 160));
    }
    if (body.share_profile !== void 0) {
      sets.push("share_profile = ?");
      values.push(body.share_profile ? 1 : 0);
    }
    if (body.read_receipts_enabled !== void 0) {
      sets.push("read_receipts_enabled = ?");
      values.push(body.read_receipts_enabled ? 1 : 0);
    }
    if (body.public_key !== void 0) {
      sets.push("public_key = ?");
      values.push(body.public_key);
    }
    if (body.encrypted_private_key !== void 0) {
      sets.push("encrypted_private_key = ?");
      values.push(body.encrypted_private_key);
    }
    if (sets.length > 0) {
      values.push(auth.user.id);
      await env.DB.prepare(`UPDATE profiles SET ${sets.join(", ")} WHERE id = ?`).bind(...values).run();
    }
    const updated = await env.DB.prepare("SELECT * FROM profiles WHERE id = ?").bind(auth.user.id).first();
    return jsonResponse([normalizeProfile(updated)]);
  }
  if (pathname === "/api/avatar" && method === "POST") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. G\xFCltiges Token erforderlich.", 401);
    if (!env.FILES) return errorResponse('R2-Bucket-Bindung "FILES" fehlt.', 500);
    const contentType = (request.headers.get("Content-Type") || "").toLowerCase();
    if (!contentType.startsWith("image/")) return errorResponse("Nur Bilddateien erlaubt.", 400);
    const buf = await request.arrayBuffer();
    if (!buf || buf.byteLength === 0) return errorResponse("Keine Bilddaten empfangen.", 400);
    if (buf.byteLength > 512 * 1024) return errorResponse("Profilbild ist zu gro\xDF (max. 512 KB).", 413);
    const old = await env.DB.prepare("SELECT avatar_file_id FROM profiles WHERE id = ?").bind(auth.user.id).first();
    const fileId = `avatars/${auth.user.id}/${crypto.randomUUID()}.bin`;
    await env.FILES.put(fileId, buf, { httpMetadata: { contentType: "application/octet-stream" } });
    await env.DB.prepare("UPDATE profiles SET avatar_file_id = ?, avatar_url = NULL WHERE id = ?").bind(fileId, auth.user.id).run();
    if (old && old.avatar_file_id) {
      try {
        await env.FILES.delete(old.avatar_file_id);
      } catch (e) {
      }
    }
    return jsonResponse({ success: true, avatar_url: `/api/avatars/${auth.user.id}` });
  }
  const avatarMatch = pathname.match(/^\/api\/avatars\/([^/]+)$/);
  if (avatarMatch && method === "GET") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. G\xFCltiges Token erforderlich.", 401);
    if (!env.FILES) return errorResponse('R2-Bucket-Bindung "FILES" fehlt.', 500);
    const targetId = decodeURIComponent(avatarMatch[1]);
    const row = await env.DB.prepare("SELECT avatar_file_id, share_profile, is_disabled FROM profiles WHERE id = ?").bind(targetId).first();
    if (!row || !row.avatar_file_id || row.is_disabled) return errorResponse("Avatar nicht gefunden.", 404);
    if (!row.share_profile && auth.user.id !== targetId) return errorResponse("Avatar nicht freigegeben.", 403);
    const object = await env.FILES.get(row.avatar_file_id);
    if (!object) return errorResponse("Avatar nicht gefunden.", 404);
    return new Response(object.body, {
      status: 200,
      headers: {
        "Content-Type": "application/octet-stream",
        "Cache-Control": "private, max-age=300",
        "Vary": "Authorization"
      }
    });
  }
  if (pathname === "/api/link-preview" && method === "GET") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. G\xFCltiges Token erforderlich.", 401);
    const target = url.searchParams.get("url") || "";
    if (!target) return errorResponse("url erforderlich.", 400);
    const result = await buildLinkPreview(target);
    if (result.error) return errorResponse(result.error, result.status || 400);
    return jsonResponse(result.preview);
  }
  if (pathname === "/api/geo/search" && method === "GET") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. G\xFCltiges Token erforderlich.", 401);
    const q = url.searchParams.get("q") || "";
    try {
      const results = await geocodeAddress(q);
      return jsonResponse({ results });
    } catch (e) {
      return errorResponse("Adresssuche fehlgeschlagen.", 502);
    }
  }
  if (pathname === "/api/geo/reverse" && method === "GET") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. G\xFCltiges Token erforderlich.", 401);
    const lat = parseFloat(url.searchParams.get("lat") || "");
    const lon = parseFloat(url.searchParams.get("lon") || "");
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      return errorResponse("G\xFCltige Koordinaten erforderlich.", 400);
    }
    try {
      const result = await reverseGeocode(lat, lon);
      return jsonResponse(result || { lat, lon, display_name: `${lat.toFixed(5)}, ${lon.toFixed(5)}`, name: "Standort" });
    } catch (e) {
      return errorResponse("Standortsuche fehlgeschlagen.", 502);
    }
  }
  if (pathname === "/api/contacts") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. G\xFCltiges Token erforderlich.", 401);
    if (method === "GET") {
      const res = await env.DB.prepare("SELECT * FROM user_contacts WHERE user_id = ?").bind(auth.user.id).all();
      return jsonResponse(res && res.results || []);
    }
    if (method === "POST") {
      const body = await readJsonBody(request);
      const contact_number = typeof body.contact_number === "string" ? body.contact_number.trim() : "";
      const nickname = body.nickname ? String(body.nickname).slice(0, 80) : null;
      if (!contact_number) return errorResponse("contact_number erforderlich.", 400);
      const existing = await env.DB.prepare("SELECT id FROM user_contacts WHERE user_id = ? AND contact_number = ?").bind(auth.user.id, contact_number).first();
      let contactId;
      if (existing) {
        contactId = existing.id;
        await env.DB.prepare("UPDATE user_contacts SET nickname = ? WHERE id = ?").bind(nickname, contactId).run();
      } else {
        contactId = crypto.randomUUID();
        await env.DB.prepare("INSERT INTO user_contacts (id, user_id, contact_number, nickname, created_at) VALUES (?, ?, ?, ?, ?)").bind(contactId, auth.user.id, contact_number, nickname, (/* @__PURE__ */ new Date()).toISOString()).run();
      }
      const targetUserId = await resolveUserIdFromNumber(env, contact_number);
      if (targetUserId && targetUserId !== auth.user.id) {
        ctx.waitUntil(sendPushNotification(env, targetUserId, { title: "SQUALL", body: "Neuer Kontakt hat sich verbunden", type: "contact" }));
      }
      const row = await env.DB.prepare("SELECT * FROM user_contacts WHERE id = ?").bind(contactId).first();
      return jsonResponse([row]);
    }
    if (method === "DELETE") {
      const contactNumber = url.searchParams.get("contact_number");
      if (!contactNumber) return errorResponse("contact_number erforderlich.", 400);
      await env.DB.prepare("DELETE FROM user_contacts WHERE user_id = ? AND contact_number = ?").bind(auth.user.id, contactNumber).run();
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
  }
  if (pathname === "/api/burners") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. G\xFCltiges Token erforderlich.", 401);
    if (method === "GET") {
      const res = await env.DB.prepare("SELECT * FROM disposable_numbers WHERE user_id = ?").bind(auth.user.id).all();
      return jsonResponse((res && res.results || []).map((row) => normalizeBooleanFields(row, ["active"])));
    }
    if (method === "POST") {
      const body = await readJsonBody(request);
      const burnerNumber = typeof body.burner_number === "string" ? body.burner_number.trim() : "";
      if (!burnerNumber || !/^\d{8}$/.test(burnerNumber)) return errorResponse("G\xFCltige 8-stellige burner_number erforderlich.", 400);
      const id = body.id || crypto.randomUUID();
      const active = body.active === false || body.active === 0 || body.active === "false" ? 0 : 1;
      try {
        await env.DB.prepare("INSERT INTO disposable_numbers (id, user_id, burner_number, active, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)").bind(id, auth.user.id, burnerNumber, active, body.expires_at || null, (/* @__PURE__ */ new Date()).toISOString()).run();
      } catch (e) {
        return errorResponse("Einweg-Nummer konnte nicht erstellt werden (bereits vergeben?).", 409);
      }
      const row = await env.DB.prepare("SELECT * FROM disposable_numbers WHERE id = ?").bind(id).first();
      return jsonResponse([normalizeBooleanFields(row, ["active"])]);
    }
    if (method === "DELETE") {
      const burnerId = url.searchParams.get("id");
      if (!burnerId) return errorResponse("id erforderlich.", 400);
      await env.DB.prepare("DELETE FROM disposable_numbers WHERE id = ? AND user_id = ?").bind(burnerId, auth.user.id).run();
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
  }
  if (pathname === "/api/messages" && method === "POST") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. G\xFCltiges Token erforderlich.", 401);
    const body = await readJsonBody(request);
    if (!body.recipient_number || !body.encrypted_payload) {
      return errorResponse("recipient_number und encrypted_payload erforderlich.", 400);
    }
    const owned = await getOwnedNumbers(env, auth.user.id);
    let senderNumber = typeof body.sender_number === "string" ? body.sender_number.trim() : "";
    if (!senderNumber || !owned.includes(senderNumber)) senderNumber = owned[0] || auth.profile.main_number;
    const stored = await storeEncryptedMessage(env, {
      senderId: auth.user.id,
      senderNumber,
      recipientNumber: String(body.recipient_number),
      encryptedPayload: body.encrypted_payload
    });
    await broadcastToUsers(env, [auth.user.id, stored.recipientId], { type: "message", message: stored.message });
    if (stored.recipientId !== auth.user.id) {
      const messageType = String(body.message_type || body.type || "message");
      const isCallOffer = messageType === "call" || messageType === "call-offer";
      if (messageType !== "call-signal") {
        const pushPayload = buildMessagePushPayload({
          senderProfile: auth.profile,
          senderNumber: stored.senderNumber,
          roomId: stored.roomId,
          messageId: stored.message.id,
          isCall: isCallOffer
        });
        ctx.waitUntil(sendPushNotification(env, stored.recipientId, pushPayload));
      }
    }
    return jsonResponse(stored.message, 201);
  }
  if (pathname === "/api/messages" && method === "GET") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. G\xFCltiges Token erforderlich.", 401);
    const roomId = url.searchParams.get("room_id");
    if (roomId) {
      return jsonResponse(await getRoomMessages(env, {
        userId: auth.user.id,
        roomId,
        limit: url.searchParams.get("limit"),
        before: url.searchParams.get("before")
      }));
    }
    const recipientNumber = url.searchParams.get("recipient_number");
    if (recipientNumber) {
      const owned = await getOwnedNumbers(env, auth.user.id);
      if (!owned.includes(recipientNumber)) return errorResponse("Kein Zugriff auf diese Nachrichten.", 403);
      const nowIso = (/* @__PURE__ */ new Date()).toISOString();
      const res = await env.DB.prepare(
        "SELECT * FROM messages WHERE recipient_id = ? AND (expires_at IS NULL OR expires_at > ?) AND viewed_at IS NULL ORDER BY created_at ASC"
      ).bind(auth.user.id, nowIso).all();
      return jsonResponse((res && res.results || []).map(serializeMessage));
    }
    return errorResponse("room_id oder recipient_number erforderlich.", 400);
  }
  if (pathname === "/api/messages/pending" && method === "GET") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. G\xFCltiges Token erforderlich.", 401);
    const sinceRaw = url.searchParams.get("since");
    const sinceMs = sinceRaw ? Date.parse(sinceRaw) : NaN;
    const nowMs = Date.now();
    const maxAgeMs = 12e4;
    const effectiveSinceMs = Number.isFinite(sinceMs) && sinceMs <= nowMs ? Math.max(sinceMs, nowMs - maxAgeMs) : nowMs - 6e4;
    const sinceIso = new Date(effectiveSinceMs).toISOString();
    const nowIso = new Date(nowMs).toISOString();
    const res = await env.DB.prepare(
      `SELECT * FROM messages
       WHERE recipient_id = ? AND created_at >= ? AND (expires_at IS NULL OR expires_at > ?)
       ORDER BY created_at ASC LIMIT 50`
    ).bind(auth.user.id, sinceIso, nowIso).all();
    return jsonResponse((res && res.results || []).map(serializeMessage));
  }
  if (pathname === "/api/messages" && method === "DELETE") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. G\xFCltiges Token erforderlich.", 401);
    const msgId = url.searchParams.get("id");
    if (!msgId) return errorResponse("id erforderlich.", 400);
    const row = await env.DB.prepare("SELECT * FROM messages WHERE id = ?").bind(msgId).first();
    if (!row) return new Response(null, { status: 204, headers: CORS_HEADERS });
    if (row.sender_id !== auth.user.id && row.recipient_id !== auth.user.id) {
      return errorResponse("Keine Berechtigung f\xFCr diese Nachricht.", 403);
    }
    await env.DB.prepare("DELETE FROM messages WHERE id = ?").bind(msgId).run();
    await broadcastToUsers(env, [row.sender_id, row.recipient_id], {
      type: "message_deleted",
      id: row.id,
      room_id: row.room_id,
      reason: "deleted"
    });
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (pathname === "/api/messages/delivered" && method === "POST") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. G\xFCltiges Token erforderlich.", 401);
    const body = await readJsonBody(request);
    const result = await markMessagesDelivered(env, { userId: auth.user.id, messageIds: body.message_ids });
    for (const group of result.groups || []) {
      await broadcastToUsers(env, [group.sender_id], {
        type: "message_receipt",
        status: "delivered",
        room_id: group.room_id,
        message_ids: group.message_ids,
        delivered_at: group.delivered_at
      });
    }
    const updated = (result.groups || []).reduce((sum, group) => sum + group.message_ids.length, 0);
    return jsonResponse({ success: true, updated, delivered_at: result.delivered_at || null });
  }
  if (pathname === "/api/messages/read" && method === "POST") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. G\xFCltiges Token erforderlich.", 401);
    const body = await readJsonBody(request);
    const result = await markRoomRead(env, { userId: auth.user.id, roomId: body.room_id });
    for (const group of result.groups || []) {
      await broadcastToUsers(env, [group.sender_id], {
        type: "message_receipt",
        status: "read",
        room_id: group.room_id,
        message_ids: group.message_ids,
        read_at: group.read_at,
        delivered_at: group.delivered_at
      });
    }
    const updated = (result.groups || []).reduce((sum, group) => sum + group.message_ids.length, 0);
    return jsonResponse({
      success: true,
      updated,
      read_receipts_enabled: result.read_receipts_enabled !== false,
      read_at: result.read_at || null
    });
  }
  const viewedMatch = pathname.match(/^\/api\/messages\/([^/]+)\/viewed$/);
  if (viewedMatch && method === "POST") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. G\xFCltiges Token erforderlich.", 401);
    const result = await markMessageViewed(env, { userId: auth.user.id, messageId: decodeURIComponent(viewedMatch[1]) });
    if (result.deleted) {
      await broadcastToUsers(env, result.participants, {
        type: "message_deleted",
        id: result.id,
        room_id: result.room_id,
        reason: "viewed"
      });
    }
    return jsonResponse({ success: true, deleted: !!result.deleted, already_deleted: !!result.already_deleted });
  }
  const convMatch = pathname.match(/^\/api\/conversations\/([^/]+)\/messages$/);
  if (convMatch && method === "GET") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. G\xFCltiges Token erforderlich.", 401);
    const result = await getConversationMessages(env, {
      userId: auth.user.id,
      peerParam: decodeURIComponent(convMatch[1]),
      limit: url.searchParams.get("limit"),
      before: url.searchParams.get("before")
    });
    return jsonResponse(result);
  }
  const roomMsgMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/messages$/);
  if (roomMsgMatch && method === "GET") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. G\xFCltiges Token erforderlich.", 401);
    return jsonResponse(await getRoomMessages(env, {
      userId: auth.user.id,
      roomId: decodeURIComponent(roomMsgMatch[1]),
      limit: url.searchParams.get("limit"),
      before: url.searchParams.get("before")
    }));
  }
  if (pathname === "/api/chats" && method === "GET") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. G\xFCltiges Token erforderlich.", 401);
    return jsonResponse(await getChatsForUser(env, auth.user.id));
  }
  if (pathname === "/api/chats" && method === "DELETE") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. G\xFCltiges Token erforderlich.", 401);
    const result = await deleteAllChatsForUser(env, auth.user.id);
    for (const room of result.rooms) {
      await broadcastToUsers(env, room.participants, { type: "chat_deleted", room_id: room.room_id, cleared_before: (/* @__PURE__ */ new Date()).toISOString(), deleted_by: auth.user.id });
    }
    return jsonResponse({ success: true, deleted_rooms: result.deleted_rooms });
  }
  const retentionMatch = pathname.match(/^\/api\/chats\/([^/]+)\/retention$/);
  if (retentionMatch && (method === "PUT" || method === "POST")) {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. G\xFCltiges Token erforderlich.", 401);
    const body = await readJsonBody(request);
    const result = await setChatRetention(env, {
      userId: auth.user.id,
      roomId: decodeURIComponent(retentionMatch[1]),
      retentionMode: body.retention_mode || body.mode,
      retentionSeconds: body.retention_seconds !== void 0 ? body.retention_seconds : body.seconds
    });
    const updatePayload = {
      type: "chat_updated",
      room_id: result.room_id,
      retention_mode: result.retention_mode,
      retention_seconds: result.retention_seconds
    };
    await broadcastToUsers(env, result.participants, updatePayload);
    if (result.purged_ids.length) {
      await broadcastToUsers(env, result.participants, {
        type: "messages_deleted",
        ids: result.purged_ids,
        room_id: result.room_id,
        reason: "expired"
      });
    }
    return jsonResponse({
      success: true,
      room_id: result.room_id,
      retention_mode: result.retention_mode,
      retention_seconds: result.retention_seconds,
      purged_ids: result.purged_ids
    });
  }
  const chatMatch = pathname.match(/^\/api\/chats\/([^/]+)$/);
  if (chatMatch && method === "DELETE") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. G\xFCltiges Token erforderlich.", 401);
    const result = await deleteChatForUser(env, { userId: auth.user.id, roomId: decodeURIComponent(chatMatch[1]) });
    await broadcastToUsers(env, result.participants, {
      type: "chat_deleted",
      room_id: result.room_id,
      cleared_before: result.cleared_before,
      deleted_by: auth.user.id
    });
    return jsonResponse({ success: true, room_id: result.room_id, cleared_before: result.cleared_before });
  }
  if (pathname === "/api/upload" && method === "POST") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. G\xFCltiges Token erforderlich.", 401);
    if (!env.FILES) return errorResponse('R2-Bucket-Bindung "FILES" fehlt.', 500);
    const upLimit = await checkRateLimit(env, `upload:${auth.user.id}`, 100, 86400);
    if (!upLimit.allowed) return jsonResponse({ error: "Upload-Limit erreicht. Bitte sp\xE4ter erneut versuchen." }, 429, { "Retry-After": String(upLimit.retryAfter) });
    const blobBuffer = await request.arrayBuffer();
    if (!blobBuffer || blobBuffer.byteLength === 0) return errorResponse("Keine Datei-Daten empfangen.", 400);
    if (blobBuffer.byteLength > 25 * 1024 * 1024) return errorResponse("Datei ist zu gro\xDF (max. 25 MB).", 413);
    const folderParam = url.searchParams.get("folder") || url.searchParams.get("type");
    const folder = folderParam === "audios" || folderParam === "voice" ? "audios" : "files";
    const roomId = url.searchParams.get("room_id") || null;
    if (roomId) {
      const parts = await getRoomParticipants(env, roomId);
      if (!parts.includes(auth.user.id)) return errorResponse("Kein Zugriff auf diesen Raum.", 403);
    }
    const filePath = `${folder}/${crypto.randomUUID()}.bin`;
    await env.FILES.put(filePath, blobBuffer, { httpMetadata: { contentType: "application/octet-stream" } });
    await env.DB.prepare("INSERT INTO file_ownership (file_id, room_id, sender_id, created_at) VALUES (?, ?, ?, ?)").bind(filePath, roomId, auth.user.id, (/* @__PURE__ */ new Date()).toISOString()).run();
    return jsonResponse({ file_url: `/api/files/${filePath}`, file_id: filePath });
  }
  if (pathname === "/api/files/burn" && method === "POST") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. G\xFCltiges Token erforderlich.", 401);
    const body = await readJsonBody(request);
    const fileId = body.file_id || body.file_path;
    if (!fileId) return errorResponse("file_id oder file_path ist erforderlich.", 400);
    const cleanPath = String(fileId).replace(/^\/+/, "").replace(/^api\/files\//, "");
    if (!/^(files|audios)\/[A-Za-z0-9-]+\.bin$/.test(cleanPath)) {
      return errorResponse("Ung\xFCltige Datei-ID.", 400);
    }
    const allowed = await canAccessFile(env, auth, cleanPath);
    if (!allowed) return errorResponse("Keine Berechtigung f\xFCr diese Datei.", 403);
    if (env.FILES) await env.FILES.delete(cleanPath);
    await env.DB.prepare("DELETE FROM file_ownership WHERE file_id = ?").bind(cleanPath).run();
    return jsonResponse({ success: true, message: "Datei dauerhaft aus Storage gel\xF6scht (burned)." });
  }
  if (pathname.startsWith("/api/files/") && method === "GET") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. G\xFCltiges Token erforderlich.", 401);
    if (!env.FILES) return errorResponse('R2-Bucket-Bindung "FILES" fehlt.', 500);
    const fileId = decodeURIComponent(pathname.replace("/api/files/", ""));
    if (!fileId || !/^(files|audios|avatars)\/[A-Za-z0-9/_-]+\.bin$/.test(fileId)) {
      return errorResponse("Datei-ID erforderlich.", 400);
    }
    if (!fileId.startsWith("avatars/")) {
      const allowed = await canAccessFile(env, auth, fileId);
      if (!allowed) return errorResponse("Keine Berechtigung f\xFCr diese Datei.", 403);
    }
    const object = await env.FILES.get(fileId);
    if (!object) return errorResponse("Datei nicht gefunden oder bereits gel\xF6scht (burned).", 404);
    return new Response(object.body, {
      status: 200,
      headers: {
        "Content-Type": "application/octet-stream",
        "Cache-Control": "no-store, no-cache, must-revalidate, private",
        Vary: "Authorization"
      }
    });
  }
  return errorResponse("Endpoint nicht gefunden.", 404);
}
__name(handleApi, "handleApi");
var worker_default = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === "/ws") {
      return handleWebSocket(request, env, url);
    }
    if (!url.pathname.startsWith("/api/")) {
      return env.ASSETS ? env.ASSETS.fetch(request) : new Response("Not found", { status: 404 });
    }
    const cors = corsHeadersForRequest(request, env);
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: { ...CORS_HEADERS, ...cors } });
    }
    if (!env.DB) {
      return errorResponse('D1-Datenbankbindung "DB" fehlt in der Wrangler-Konfiguration.', 500, cors);
    }
    try {
      const res = await handleApi(request, env, ctx, url);
      const headers = new Headers(res.headers);
      for (const [k, v] of Object.entries(cors)) headers.set(k, v);
      return new Response(res.body, { status: res.status, headers });
    } catch (err) {
      const status = err && Number.isInteger(err.status) ? err.status : 500;
      return jsonResponse({ error: err && err.message || "Serverfehler im Cloudflare Worker." }, status, cors);
    }
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil((async () => {
      try {
        await ensureLegacyRoomsMigrated(env);
      } catch (err) {
        console.error("room migration error:", err);
      }
      try {
        const result = await purgeExpiredMessages(env);
        console.log("scheduled purge:", JSON.stringify(result));
      } catch (err) {
        console.error("scheduled purge error:", err);
      }
    })());
  }
};
export {
  RealtimeHub,
  SUPPORT_SERVICE_ID,
  worker_default as default
};
/*! Bundled license information:

hash-wasm/dist/index.esm.js:
  (*!
   * hash-wasm (https://www.npmjs.com/package/hash-wasm)
   * (c) Dani Biro
   * @license MIT
   *)
*/
//# sourceMappingURL=worker.js.map
