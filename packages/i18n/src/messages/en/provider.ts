/** The provider apps (web and mobile): operators, admins and owners. */
export const provider = {
  tabs: {
    jobs: 'Jobs',
    profile: 'Profile',
  },
  jobs: {
    empty: 'No jobs assigned yet.',
  },
  jobDetail: {
    title: 'Job {id}',
    invalidId: 'This job link isn’t valid.',
  },
  dispatch: {
    title: 'Dispatch',
    pending: 'Pending bookings',
  },
} as const;
