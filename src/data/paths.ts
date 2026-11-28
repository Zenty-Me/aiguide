import rawPaths from './paths.json';

export interface PathStep {
  /** Article id, i.e. the filename without extension. */
  id: string;
  /** Wayfinding label shown on the route rail. */
  label: string;
}

export interface LearningPath {
  code: string;
  title: string;
  summary: string;
  steps: PathStep[];
}

export const PATHS: LearningPath[] = rawPaths;
