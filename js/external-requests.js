import Alpine from 'alpinejs'
import { getExternalRequest, getExternalRequests, getPractices, getProviders } from './api-client'
import table from './plugins/table'
import {
  buildIntegrationField,
  getProviderConfig,
  getQueryParams,
  isNullOrUndefined,
  mapHttpStatusText
} from './common/utils'
import modal from './plugins/modal'
import { fetchIntegrationField } from './common/integration-field'
import { dateFilterConfig, parseDateRangeQuery, validateDateRangeLimit } from './common/date-utils'

export const externalRequests = () => {
  return {
    // Table
    table: table({
      pageSize: 20,
      pagesMax: 10,
      _search: {
        placeholder: 'Search by Accession ID...',
        param: 'accessionId'
      },
      _searchSelect: {
        id: 'practice',
        placeholder: 'Search by practice...',
        emptyLabel: 'No practices found',
        items: async (search) => {
          return (await getPractices({ search }, 1, 20)).data.map((practice) => {
            return {
              label: practice.name,
              value: practice.id
            }
          })
        },
        selected: async (id) => {
          const practice = (await getPractices({ ids: [id] }, 1, 1)).data[0]
          return practice ? { label: practice.name, value: practice.id } : null
        }
      },
      getPage: async (page, pageSize) => {
        const query = getQueryParams()
        const providers = query.provider ? query.provider.split(',') : undefined
        const method = query.method ? query.method.split(',') : undefined
        const status = query.status ? query.status.split(',') : undefined
        // Requests are always bounded: fall back to today when the date filter is missing
        const date = parseDateRangeQuery(query.date)
        validateDateRangeLimit(date)
        const practices = query.practice ? query.practice.split(',') : undefined
        const accessionId = query.accessionId?.trim() || undefined

        return await getExternalRequests({ providers, status, method, practices, date, accessionId }, page, pageSize)
      },
      processResults: async (externalRequests) => {
        const practiceIds = [...new Set(
          externalRequests
            .filter((req) => !isNullOrUndefined(req.practiceId))
            .map((req) => req.practiceId)
        )]
        const practices = practiceIds.length
          ? (await getPractices({ ids: practiceIds, includeInactive: true }, 1, 1000)).data
          : []
        externalRequests.forEach((req) => {
          req.providerLabel = getProviderConfig(req.provider).label
          req.practice = practices.find((practice) => practice.id === req.practiceId) || {}
        })
      },
      filter: {
        status: {
          id: 'status',
          type: 'checkbox',
          label: 'Response Status',
          updateQuery: true,
          items: [
            { label: '2xx', value: '2xx', checked: false },
            { label: '3xx', value: '3xx', checked: false },
            { label: '4xx', value: '4xx', checked: true },
            { label: '5xx', value: '5xx', checked: true },
          ]
        },
        provider: {
          id: 'provider',
          type: 'checkbox',
          label: 'Provider',
          updateQuery: true,
          async items() {
            return (await getProviders()).map((provider) => {
              return {
                label: getProviderConfig(provider.id).label,
                value: provider.id,
              }
            })
          },
          dropdownOptions: {
            width: '52'
          }
        },
        method: {
          id: 'method',
          type: 'checkbox',
          label: 'Request Method',
          updateQuery: true,
          items() {
            return [
              { label: 'GET', value: 'GET' },
              { label: 'POST', value: 'POST' },
              { label: 'PUT', value: 'PUT' },
              { label: 'DELETE', value: 'DELETE' },
            ]
          }
        },
        date: dateFilterConfig()
      }
    }),

    // Modal
    modal: modal({
      ref: 'externalRequestModal',
    }),
    async openModal(externalRequest) {
      this.externalRequest = null
      const req = await getExternalRequest(externalRequest._id)
      req.statusText = mapHttpStatusText(req.status)
      req.providerLabel = getProviderConfig(req.provider).label
      req.integration = buildIntegrationField(req.integrationId)
      this.externalRequest = req
      this.modal.open()
      const integration = await fetchIntegrationField(req.integrationId)
      if (this.externalRequest?._id === req._id) {
        this.externalRequest.integration = integration
      }
    },
    externalRequest: null,

    init() {
      Alpine.store('title').set('External Requests')
    }
  }
}
