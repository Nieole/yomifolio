export const homeLabels = {
  continue: 'dashboard.continueReading.title',
  libraries: 'dashboard.libraries.title',
  updated: 'arrival.updated',
  added: 'arrival.added',
  recommendations: 'dashboard.recommendations.title',
  reading: 'dashboard.reading',
  admin: 'dashboard.admin',
} as const;

export type HomeModule = keyof typeof homeLabels;
export const homeModules = Object.keys(homeLabels) as HomeModule[];
