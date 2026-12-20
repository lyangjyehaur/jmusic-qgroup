import { uiText } from './language';

export const musicLevels = [
  { value: 4, label: uiText('本命'), hint: uiText('全專都聽／會唱') },
  { value: 3, label: uiText('常聽'), hint: uiText('大部分歌都熟') },
  { value: 2, label: uiText('聽過一些'), hint: uiText('熟悉的歌有幾首') },
  { value: 1, label: uiText('只聽過幾首'), hint: uiText('聽過名字或一兩首') },
] as const;

export function musicLevelLabel(value: number) {
  return musicLevels.find(level => level.value === value)?.label ?? uiText('常聽');
}
