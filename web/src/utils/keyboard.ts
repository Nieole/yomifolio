import type { KeyboardEvent as ReactKeyboardEvent } from 'react';

/**
 * isImeComposing 判断这次按键是否属于输入法组字：组字中的回车、逗号、方向键、Esc 归输入法，
 * 自定义的按键处理器见它为真就直接返回，既不执行动作，也不调用 preventDefault。
 *
 * keyCode 229 专为 Safari：它先派发 compositionend，再派发确认候选的那次回车，
 * 到那时 isComposing 已被清掉，只剩 229 能认出这次按键是输入法的。
 */
export function isImeComposing(event: KeyboardEvent | ReactKeyboardEvent): boolean {
  const native = 'nativeEvent' in event ? event.nativeEvent : event;
  return native.isComposing || native.keyCode === 229;
}

export function isEditable(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || target.matches('input, textarea, select'));
}
