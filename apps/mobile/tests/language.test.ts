import { I18nManager } from 'react-native';
import { phone } from './fakes/phone';
import { chooseLanguage, startLanguage } from '../src/language';

const mockReload = jest.fn();
let mockDevice = 'ar';
jest.mock('expo', () => ({ reloadAppAsync: () => mockReload() }));
jest.mock('expo-secure-store', () => jest.requireActual('./fakes/phone').secureStore);
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageCode: mockDevice }] }));

const force = jest.spyOn(I18nManager, 'forceRTL').mockImplementation(() => {});
jest.spyOn(I18nManager, 'allowRTL').mockImplementation(() => {});
const mirrored = (value: boolean) => Object.defineProperty(I18nManager, 'isRTL', { value, configurable: true, writable: true });

beforeEach(() => {
  phone.reset();
  jest.clearAllMocks();
});

it.each([
  ['ar', true, 'ar'],
  ['en', false, 'en'],
  ['ku', true, 'ar'],
])('a phone in %s opens at once when the layout already fits', async (device, rtl, expected) => {
  mockDevice = device;
  mirrored(rtl);
  expect(await startLanguage()).toBe(expected);
  expect(mockReload).not.toHaveBeenCalled();
});

it('mirrors a phone in another language with one restart, and never loops', async () => {
  mockDevice = 'fr';
  mirrored(false);
  expect(await startLanguage()).toBeNull();
  expect(force).toHaveBeenCalledWith(true);
  expect(mockReload).toHaveBeenCalledTimes(1);
  expect(await startLanguage()).toBe('ar'); // the phone did not mirror: opens anyway
  expect(mockReload).toHaveBeenCalledTimes(1);
});

it('keeps the chosen language over the one of the phone', async () => {
  mockDevice = 'ar';
  mirrored(true);
  await chooseLanguage('en');
  expect(force).toHaveBeenCalledWith(false);
  mirrored(false);
  expect(await startLanguage()).toBe('en');
});
