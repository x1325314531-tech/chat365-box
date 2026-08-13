<!-- eslint-disable import/extensions -->
<template>
  <div :class="$style.SearchUserAdvanced">
    <div :class="$style['SearchUserAdvanced__filter-row']">
      <div
        :class="$style['SearchUserAdvanced__filter-select']"
        @click="toggleFilter"
      >
        <span :class="$style['SearchUserAdvanced__filter-label']"> {{ t('Search.filter.gender') }}： </span>
        <span :class="$style['SearchUserAdvanced__filter-value']">
          {{ getGenderText(userAdvanced?.gender || t('Search.filter.gender.any')) }}
        </span>
        <span :class="[$style.SearchUserAdvanced__arrow, { [$style['SearchUserAdvanced__arrow--up']]: isGenderOpen }]">
          ▼
        </span>
      </div>
    </div>
    <div
      :class="$style['SearchUserAdvanced__filter-row']"
    >
      <div
        :class="$style['SearchUserAdvanced__filter-select']"
        @click="toggleFilter"
      >
        <span :class="$style['SearchUserAdvanced__filter-label']"> {{ t('Search.filter.age') }}： </span>
        <span :class="$style['SearchUserAdvanced__filter-value']">
          {{ `${minAge || '0'}-${maxAge || '99'} ${t('Search.filter.age.yearsOld')}` }}
        </span>
      </div>
    </div>
    <div
      :class="$style['SearchUserAdvanced__filter-row-right']"
      @click="toggleFilter"
    >
      <IconSetting :class="$style['SearchUserAdvanced__filter-icon']" />
      <span :class="$style['SearchUserAdvanced__filter-text']">{{ t('Search.filter.title') }}</span>
    </div>

    <div
      v-if="isFilterPage"
      :class="$style['SearchUserAdvanced__filter-page']"
    >
      <div :class="$style['SearchUserAdvanced__filter-page-header']">
        <div
          :class="$style['SearchUserAdvanced__back-button']"
          @click="toggleFilter"
        >
          <IconBack size="24" />
        </div>
        <div :class="$style['SearchUserAdvanced__header-title']">
          {{ t('Search.filter.title') }}
        </div>
      </div>

      <div :class="$style['SearchUserAdvanced__filter-page-main']">
        <div
          :class="[$style['SearchUserAdvanced__filter-page-row'], $style['SearchUserAdvanced__bottom-line']]"
          @click="setIsGenderOpen(true)"
        >
          <span :class="$style['SearchUserAdvanced__filter-page-label']">{{ t('Search.filter.gender') }}</span>
          <div :class="$style['SearchUserAdvanced__filter-page-value']">
            <span>{{ getGenderText(tempGender) }}</span>
            <span :class="$style.SearchUserAdvanced__arrow">&gt;</span>
          </div>
        </div>
        <div
          v-if="isGenderOpen"
          :class="$style['SearchUserAdvanced__action-sheet-mask']"
        >
          <div
            ref="genderRef"
            :class="$style['SearchUserAdvanced__action-sheet-panel']"
          >
            <div
              v-for="item in genderList"
              :key="item.value"
              :class="$style['SearchUserAdvanced__action-sheet-option']"
              @click="handleTempGender(item.value)"
            >
              {{ item.label }}
            </div>
            <div
              :class="$style['SearchUserAdvanced__action-sheet-cancel']"
              @click="setIsGenderOpen(false)"
            >
              {{ t('Search.action.cancel') }}
            </div>
          </div>
        </div>
        <div :class="$style['SearchUserAdvanced__filter-page-row']">
          <span :class="$style['SearchUserAdvanced__filter-page-label']">{{ t('Search.filter.age') }}</span>
          <div :class="$style['SearchUserAdvanced__filter-page-value']">
            <span>{{ `${tempAge.min ?? 0}-${tempAge.max ?? 99}` }}</span>
          </div>
        </div>
        <Slider
          :value="[tempAge.min ?? 0, tempAge.max ?? 99]"
          :min="0"
          :max="99"
          @change="val => setTempAge({ min: val[0], max: val[1] })"
        />
      </div>

      <div :class="$style['SearchUserAdvanced__filter-page-footer']">
        <TUIButton
          :class="$style['SearchUserAdvanced__filter-confirm-button']"
          @click="handleFilterChange"
        >
          {{ t('Search.action.confirm') }}
        </TUIButton>
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { ref, watch, onMounted, onUnmounted, computed } from 'vue';
import { Gender } from 'tuikit-atomicx-vue3/chat';
import { IconBack, IconSetting, TUIButton, useUIKit } from '@tencentcloud/uikit-base-component-vue3';
import { SearchType } from '../../../../types/search';
import { Slider } from '../Slider';

interface IUserAdvancedProps {
  advancedParams?: Map<SearchType, any>;
  onAdvancedParamsChange?: (params: Map<SearchType, any>) => void;
}

const props = defineProps<IUserAdvancedProps>();

const { t } = useUIKit();

const birthdayToAge = (birthday: number) => {
  const today = new Date();
  const birthDate = new Date(Math.floor(birthday / 10000), Math.floor((birthday % 10000) / 100) - 1, birthday % 100);
  let age = today.getFullYear() - birthDate.getFullYear();
  const monthDiff = today.getMonth() - birthDate.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) {
    age -= 1;
  }
  return age;
};

const ageToBirthday = (age: number | undefined) => {
  if (age === undefined || age === null) {
    return undefined;
  }
  const today = new Date();
  const year = today.getFullYear() - age;
  return year * 10000 + (today.getMonth() + 1) * 100 + today.getDate();
};

const userAdvanced = ref<any>({});
const isGenderOpen = ref(false);
const isFilterPage = ref(false);
const tempAge = ref<{ min: number | undefined; max: number | undefined }>({
  min: undefined,
  max: undefined,
});
const tempGender = ref<string>('不限');
const genderRef = ref<HTMLDivElement>();

const genderList = [
  {
    value: '不限',
    label: t('Search.filter.gender.any'),
  },
  {
    value: Gender.Male,
    label: t('Search.filter.gender.male'),
  },
  {
    value: Gender.Female,
    label: t('Search.filter.gender.female'),
  },
];

const handleClickOutside = (event: MouseEvent) => {
  if (genderRef.value && !genderRef.value.contains(event.target as Node)) {
    isGenderOpen.value = false;
  }
};

onMounted(() => {
  document.addEventListener('mousedown', handleClickOutside);
});

onUnmounted(() => {
  document.removeEventListener('mousedown', handleClickOutside);
});

watch(
  () => props.advancedParams,
  (newParams) => {
    const userParams = newParams?.get(SearchType.USER) || {};
    userAdvanced.value = {
      ...userAdvanced.value,
      ...userParams,
    };
    tempGender.value = userParams?.gender || '不限';
    tempAge.value = {
      min: userParams?.maxBirthday ? birthdayToAge(userParams?.maxBirthday) : undefined,
      max: userParams?.minBirthday ? birthdayToAge(userParams?.minBirthday) : undefined,
    };
  },
  { immediate: true },
);

const toggleFilter = () => {
  isFilterPage.value = !isFilterPage.value;
};

const handleFilterChange = () => {
  toggleFilter();
  const isSameGender = userAdvanced.value?.gender === tempGender.value;
  const isSameMinBirthday = userAdvanced.value?.minBirthday === ageToBirthday(tempAge.value.max);
  const isSameMaxBirthday = userAdvanced.value?.maxBirthday === ageToBirthday(tempAge.value.min);
  if (isSameGender && isSameMinBirthday && isSameMaxBirthday) {
    return;
  }
  if (props.onAdvancedParamsChange) {
    const newParams = new Map(props.advancedParams || []);
    newParams.set(SearchType.USER, {
      ...userAdvanced.value,
      gender: tempGender.value === '不限' ? undefined : tempGender.value,
      minBirthday: ageToBirthday(tempAge.value.max),
      maxBirthday: ageToBirthday(tempAge.value.min),
    });
    props.onAdvancedParamsChange(newParams);
  }
};

const handleTempGender = (value: string) => {
  tempGender.value = value;
  isGenderOpen.value = false;
};

const setIsGenderOpen = (value: boolean) => {
  isGenderOpen.value = value;
};

const setTempAge = (value: { min: number | undefined; max: number | undefined }) => {
  tempAge.value = value;
};

const minAge = computed(() =>
  userAdvanced.value?.maxBirthday ? birthdayToAge(userAdvanced.value.maxBirthday) : undefined,
);
const maxAge = computed(() =>
  userAdvanced.value?.minBirthday ? birthdayToAge(userAdvanced.value.minBirthday) : undefined,
);

const getGenderText = (gender: string) => {
  switch (gender) {
    case Gender.Male:
      return t('Search.filter.gender.male');
    case Gender.Female:
      return t('Search.filter.gender.female');
    default:
      return t('Search.filter.gender.any');
  }
};
</script>

<style lang="scss" module>
@use './UserAdvanced.scss';
</style>
