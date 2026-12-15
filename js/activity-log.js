import Alpine from 'alpinejs'
import { getActivityLog, getOrganizations, getPractices, getProviders } from './api-client'
import table from './plugins/table'
import modal from './plugins/modal'
import {
  getProviderConfig,
  getQueryParams,
  integrationUrl,
  removeQueryParam,
  setQueryParam
} from './common/utils'
import {
  dateFilterConfig,
  dateFilterValueToDates,
  defaultLast7DaysDateFilterValue,
  parseDateRange,
  parseDateRangeQuery,
  validateDateRangeLimit
} from './common/date-utils'

const UUID_REGEX = new RegExp(
  '^(?:[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|' +
  '00000000-0000-0000-0000-000000000000)$',
  'i'
)

const formatPracticeLabel = (practice) => (practice.deletedAt ? `${practice.name} (deleted)` : practice.name)

export const activityLog = () => {
  return {
    // Table
    table: table({
      pageSize: 20,
      pagesMax: 10,
      _searchSelect: {
        id: 'practice',
        placeholder: 'Search by practice...',
        emptyLabel: 'No practices found',
        items: async (search) => {
          return (await getPractices({ search, includeInactive: true }, 1, 20)).data.map((practice) => {
            return {
              label: formatPracticeLabel(practice),
              value: practice.id
            }
          })
        },
        selected: async (id) => {
          const practice = (await getPractices({ ids: [id], includeInactive: true }, 1, 1)).data[0]
          return practice ? { label: formatPracticeLabel(practice), value: practice.id } : null
        }
      },
      _search: {
        placeholder: 'Search by actor or integration ID...',
        param: 'actor',
        aliasParams: ['integrationId'],
        resolveParam: (value) => (UUID_REGEX.test(value) ? 'integrationId' : 'actor'),
        onSearch: (param) => {
          if (param === 'integrationId') {
            removeQueryParam('date')
            window.dispatchEvent(new CustomEvent('syncFilter', { detail: { id: 'date' } }))
          } else if (!getQueryParams().date) {
            setQueryParam('date', defaultLast7DaysDateFilterValue(), { replace: true })
            window.dispatchEvent(new CustomEvent('syncFilter', { detail: { id: 'date' } }))
          }
        },
        onClear: () => {
          if (!getQueryParams().date) {
            setQueryParam('date', defaultLast7DaysDateFilterValue(), { replace: true })
            window.dispatchEvent(new CustomEvent('syncFilter', { detail: { id: 'date' } }))
          }
        }
      },
      filter: {
        organization: {
          id: 'organization',
          type: 'checkbox',
          label: 'Organization',
          updateQuery: true,
          items: async () => {
            return (await getOrganizations()).map((org) => {
              return {
                label: org.name,
                value: org.id
              }
            })
          }
        },
        provider: {
          id: 'provider',
          type: 'checkbox',
          label: 'Provider',
          updateQuery: true,
          items: async () => {
            return (await getProviders()).map((provider) => {
              return {
                label: getProviderConfig(provider.id)?.label ?? provider.id,
                value: provider.id
              }
            })
          },
          dropdownOptions: {
            width: '52'
          }
        },
        action: {
          id: 'action',
          type: 'checkbox',
          label: 'Action',
          updateQuery: true,
          items: () => {
            return [
              { label: 'Create', value: 'create' },
              { label: 'Update', value: 'update' },
              { label: 'Start', value: 'start' },
              { label: 'Stop', value: 'stop' },
              { label: 'Restart', value: 'restart' },
              { label: 'Delete', value: 'delete' }
            ]
          }
        },
        date: dateFilterConfig({
          defaultValue: () => (getQueryParams().integrationId?.trim() ? null : defaultLast7DaysDateFilterValue())
        })
      },
      getPage: async (page, pageSize) => {
        const query = getQueryParams()
        const practices = query.practice ? query.practice.split(',') : undefined
        const organizations = query.organization ? query.organization.split(',') : undefined
        const providers = query.provider ? query.provider.split(',') : undefined
        const actions = query.action ? query.action.split(',') : undefined
        const actor = query.actor?.trim() || undefined
        const integrationId = query.integrationId?.trim() || undefined
        // Integration history is unbounded unless a date filter is set; other searches default to the last 7 days
        const date = integrationId
          ? (query.date && dateFilterValueToDates(query.date) !== null ? parseDateRange(query.date) : undefined)
          : parseDateRangeQuery(query.date, defaultLast7DaysDateFilterValue())
        if (!integrationId) {
          validateDateRangeLimit(date)
        }

        return await getActivityLog(
          { practices, organizations, providers, actions, actor, integrationId, date },
          page,
          pageSize
        )
      },
      processResults: (entries) => {
        entries.forEach((entry) => {
          const providerId = entry.context?.providerId
          entry.providerLabel = getProviderConfig(providerId)?.label ?? providerId ?? '—'
          entry.integrationUrl = entry.context?.deleted ? null : integrationUrl(entry.resourceId)
          entry.rawJson = JSON.stringify({
            id: entry.id,
            createdAt: entry.createdAt,
            resourceType: entry.resourceType,
            resourceId: entry.resourceId,
            action: entry.action,
            actorType: entry.actorType,
            actor: entry.actor,
            error: entry.error,
            context: entry.context
          }, null, 2)
        })
      }
    }),

    detailModal: modal({
      ref: 'activityLogModal',
      data: {
        entry: null
      },
      onHide: (_self, data) => {
        data.entry = null
      }
    }),
    openDetailModal(entry) {
      this.detailModal.open({ entry })
    },

    init() {
      Alpine.store('title').set('Activity Log')
    }
  }
}
