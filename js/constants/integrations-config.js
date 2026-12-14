export const INTEGRATIONS_CONFIG = [
  {
    status: 'RUNNING',
    color: 'green',
    operations: ['test', 'stop', 'restart']
  },
  {
    status: 'STOPPED',
    color: 'red',
    operations: ['test', 'start']
  },
  {
    status: 'NEW',
    color: 'blue',
    operations: ['test', 'start']
  }
]

// The statuses an integration can be deleted in: the engine has no jobs for it
export const DELETABLE_STATUSES = ['STOPPED', 'NEW']

// The id of the integration just deleted, for the integrations list to say so once (sessionStorage: this tab only)
export const DELETED_INTEGRATION_KEY = 'deletedIntegration'
