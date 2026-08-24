import { provide, reactive } from 'vue';

export function useLiveChatProvide({
  domRefs,
  methods,
  state,
} = {}) {
  const imContext = {
    state: reactive(state),
    methods,
    domRefs,
  };

  provide('imContext', imContext);

  return imContext;
}
