export const BTN = {
  erakekan: 'ئەرکەکان',
  addType: 'زیادکردنی جۆر',
  addWork: 'زیادکردنی ئەرک',
  list: 'لیستی ئەرکەکان',
  removeType: 'سڕینەوەی جۆر',
  removeWork: 'سڕینەوەی ئەرک',
  help: 'یارمەتی',
  back: 'گەڕانەوە',
} as const;

export function controlHomeKeyboard() {
  return {
    keyboard: [[BTN.erakekan], [BTN.help]],
    resize_keyboard: true,
  };
}

export function controlErakekanKeyboard() {
  return {
    keyboard: [
      [BTN.addType, BTN.addWork],
      [BTN.list],
      [BTN.removeType, BTN.removeWork],
      [BTN.back],
    ],
    resize_keyboard: true,
  };
}

export function pointHomeKeyboard() {
  return {
    keyboard: [[BTN.erakekan], [BTN.help]],
    resize_keyboard: true,
  };
}
