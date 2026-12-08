export const ME_QUERY = `
  query Me {
    me {
      uid
      displayName
      email
      photoURL
    }
  }
`;

export const MY_TEAMS_QUERY = `
  query MyTeams($cursor: ID) {
    myTeams(cursor: $cursor) {
      id
      name
      myRole
    }
  }
`;

export const EXPORT_USER_COLLECTIONS_JSON_QUERY = `
  query ExportUserCollectionsJSON($collectionType: ReqType!) {
    exportUserCollectionsToJSON(collectionType: $collectionType) {
      exportedCollection
      collectionType
    }
  }
`;

export const EXPORT_TEAM_COLLECTIONS_JSON_QUERY = `
  query ExportTeamCollectionsJSON($teamID: ID!) {
    exportCollectionsToJSON(teamID: $teamID)
  }
`;

export const USER_ENVIRONMENTS_QUERY = `
  query UserEnvironments {
    me {
      environments {
        id
        name
        variables
        isGlobal
      }
    }
  }
`;

export const TEAM_ENVIRONMENTS_QUERY = `
  query TeamEnvironments($teamID: ID!) {
    team(teamID: $teamID) {
      teamEnvironments {
        id
        teamID
        name
        variables
      }
    }
  }
`;

export const UPDATE_USER_COLLECTION_MUTATION = `
  mutation UpdateUserCollection($userCollectionID: ID!, $newTitle: String, $data: String) {
    updateUserCollection(userCollectionID: $userCollectionID, newTitle: $newTitle, data: $data) {
      id
      title
      data
    }
  }
`;

export const DELETE_USER_COLLECTION_MUTATION = `
  mutation DeleteUserCollection($userCollectionID: ID!) {
    deleteUserCollection(userCollectionID: $userCollectionID)
  }
`;

export const CREATE_ROOT_TEAM_COLLECTION_MUTATION = `
  mutation CreateRootTeamCollection($teamID: ID!, $title: String!, $data: String) {
    createRootCollection(teamID: $teamID, title: $title, data: $data) {
      id
      title
      data
    }
  }
`;

export const CREATE_CHILD_TEAM_COLLECTION_MUTATION = `
  mutation CreateChildTeamCollection($collectionID: ID!, $title: String!, $data: String) {
    createChildCollection(collectionID: $collectionID, childTitle: $title, data: $data) {
      id
      title
      data
    }
  }
`;

export const UPDATE_TEAM_COLLECTION_MUTATION = `
  mutation UpdateTeamCollection($collectionID: ID!, $newTitle: String, $data: String) {
    updateTeamCollection(collectionID: $collectionID, newTitle: $newTitle, data: $data) {
      id
      title
      data
    }
  }
`;

export const DELETE_TEAM_COLLECTION_MUTATION = `
  mutation DeleteTeamCollection($collectionID: ID!) {
    deleteCollection(collectionID: $collectionID)
  }
`;

export const CREATE_REST_USER_REQUEST_MUTATION = `
  mutation CreateRESTUserRequest($collectionID: ID!, $title: String!, $request: String!) {
    createRESTUserRequest(collectionID: $collectionID, title: $title, request: $request) {
      id
      title
      request
      collectionID
      type
    }
  }
`;

export const CREATE_GQL_USER_REQUEST_MUTATION = `
  mutation CreateGQLUserRequest($collectionID: ID!, $title: String!, $request: String!) {
    createGQLUserRequest(collectionID: $collectionID, title: $title, request: $request) {
      id
      title
      request
      collectionID
      type
    }
  }
`;

export const UPDATE_REST_USER_REQUEST_MUTATION = `
  mutation UpdateRESTUserRequest($id: ID!, $title: String, $request: String) {
    updateRESTUserRequest(id: $id, title: $title, request: $request) {
      id
      title
      request
      collectionID
      type
    }
  }
`;

export const UPDATE_GQL_USER_REQUEST_MUTATION = `
  mutation UpdateGQLUserRequest($id: ID!, $title: String, $request: String) {
    updateGQLUserRequest(id: $id, title: $title, request: $request) {
      id
      title
      request
      collectionID
      type
    }
  }
`;

export const DELETE_USER_REQUEST_MUTATION = `
  mutation DeleteUserRequest($id: ID!) {
    deleteUserRequest(id: $id)
  }
`;

export const CREATE_TEAM_REQUEST_MUTATION = `
  mutation CreateTeamRequest($collectionID: ID!, $teamID: ID!, $title: String!, $request: String!) {
    createRequestInCollection(
      collectionID: $collectionID
      data: { teamID: $teamID, title: $title, request: $request }
    ) {
      id
      title
      request
      collectionID
      teamID
    }
  }
`;

export const UPDATE_TEAM_REQUEST_MUTATION = `
  mutation UpdateTeamRequest($requestID: ID!, $title: String!, $request: String!) {
    updateRequest(requestID: $requestID, data: { title: $title, request: $request }) {
      id
      title
      request
      collectionID
      teamID
    }
  }
`;

export const DELETE_TEAM_REQUEST_MUTATION = `
  mutation DeleteTeamRequest($requestID: ID!) {
    deleteRequest(requestID: $requestID)
  }
`;

export const CREATE_USER_ENVIRONMENT_MUTATION = `
  mutation CreateUserEnvironment($name: String!, $variables: String!) {
    createUserEnvironment(name: $name, variables: $variables) {
      id
      name
      variables
      isGlobal
    }
  }
`;

export const UPDATE_USER_ENVIRONMENT_MUTATION = `
  mutation UpdateUserEnvironment($id: ID!, $name: String!, $variables: String!) {
    updateUserEnvironment(id: $id, name: $name, variables: $variables) {
      id
      name
      variables
      isGlobal
    }
  }
`;

export const DELETE_USER_ENVIRONMENT_MUTATION = `
  mutation DeleteUserEnvironment($id: ID!) {
    deleteUserEnvironment(id: $id)
  }
`;

export const CREATE_TEAM_ENVIRONMENT_MUTATION = `
  mutation CreateTeamEnvironment($teamID: ID!, $name: String!, $variables: String!) {
    createTeamEnvironment(teamID: $teamID, name: $name, variables: $variables) {
      id
      name
      variables
      teamID
    }
  }
`;

export const UPDATE_TEAM_ENVIRONMENT_MUTATION = `
  mutation UpdateTeamEnvironment($id: ID!, $name: String!, $variables: String!) {
    updateTeamEnvironment(id: $id, name: $name, variables: $variables) {
      id
      name
      variables
      teamID
    }
  }
`;

export const DELETE_TEAM_ENVIRONMENT_MUTATION = `
  mutation DeleteTeamEnvironment($id: ID!) {
    deleteTeamEnvironment(id: $id)
  }
`;
