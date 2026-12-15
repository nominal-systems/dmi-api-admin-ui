import { getQueryParams, isNullOrUndefinedOrEmpty, removeQueryParam, setQueryParam } from '../common/utils'

const defaultOptions = {
  placeholder: 'Search...',
  label: 'Search',
  // The page query parameter that holds the search
  param: 'search',
  // Other query parameters that may hold the same search (e.g. an exact ID)
  aliasParams: [],
  // Picks the query parameter that holds the submitted term; defaults to `param`
  resolveParam: null,
  onSearch: null,
  onClear: null
}

export default function (Alpine) {
  Alpine.directive('search', (el, { value, modifiers, expression }, { effect, evaluate, evaluateLater, cleanup }) => {
    if (!value) {
      const options = Object.assign({}, defaultOptions, evaluate(expression))
      handleRoot(el, Alpine, options)
    } else if (value === 'input') {
      handleInput(el, Alpine)
    } else if (value === 'button') {
      handleButton(el, Alpine)
    }
  })
}

function handleRoot(el, Alpine, options) {
  Alpine.bind(el, {
    'x-data'() {
      const queryParams = getQueryParams()
      const value = [options.param, ...options.aliasParams]
        .map((param) => queryParams[param])
        .find((query) => !isNullOrUndefinedOrEmpty(query)) || null
      this.query = value
      return {
        placeholder: options.placeholder,
        label: options.label,
        query: this.query,
        dirty: this.query || false,
        clear() {
          this.query = null
          this.dirty = false
          removeQueryParam(options.param)
          options.aliasParams.forEach((param) => removeQueryParam(param))
          if (options.onClear) {
            options.onClear()
          }
          this.$dispatch('filter', {
            page: 1
          })
        },
        search() {
          const trimmed = this.query?.trim() || null
          this.query = trimmed
          removeQueryParam(options.param)
          options.aliasParams.forEach((param) => removeQueryParam(param))
          this.dirty = !isNullOrUndefinedOrEmpty(trimmed)
          let param = null
          if (this.dirty) {
            param = options.resolveParam ? options.resolveParam(trimmed) : options.param
            setQueryParam(param, trimmed)
          }
          if (options.onSearch) {
            options.onSearch(param, trimmed)
          }
          this.$dispatch('filter', {
            query: trimmed || null,
            page: 1
          })
        }
      }
    }
  })
}

function handleInput(el, Alpine) {
  Alpine.bind(el, {
    'x-model': 'query',
    '@keyup.enter': 'search',
    '@keyup.escape': 'clear'
  })
}

function handleButton(el, Alpine) {
  Alpine.bind(el, {
    '@click': 'search'
  })
}
