export const moduleConfig = {
  "manifestVersion": 1,
  "version": "0.1.0",
  "provides": {
    "provider": "1.0.0"
  },
  "requires": {
    "kernel.agent": "^1.0.0",
    "kernel.lifecycle": "^1.1.0"
  },
  "name": "antigravity",
  "description": "使用 Chrona 主机上的 Antigravity ACP 运行文本对话。",
  "entry": "index.ts",
  "tools": [
    {
      "name": "health",
      "contract": "provider",
      "description": "health",
      "output": {
        "type": "object",
        "required": [
          "name",
          "supportsRunModel",
          "complete",
          "available",
          "sandboxed",
          "error"
        ],
        "properties": {
          "name": {
            "type": "string"
          },
          "supportsRunModel": {
            "type": "boolean"
          },
          "complete": {
            "type": "boolean"
          },
          "available": {
            "type": "boolean"
          },
          "sandboxed": {
            "type": "boolean"
          },
          "error": {
            "type": [
              "string",
              "null"
            ]
          }
        },
        "additionalProperties": false
      },
      "parameters": {
        "type": "object",
        "properties": {},
        "required": []
      },
      "visibility": [
        "kernel"
      ],
      "idempotent": false,
      "readOnly": true,
      "policy": "allow"
    },
    {
      "name": "start",
      "contract": "provider",
      "description": "start",
      "output": {
        "type": "object",
        "required": [
          "operationId"
        ],
        "properties": {
          "operationId": {
            "type": "string"
          }
        },
        "additionalProperties": false
      },
      "parameters": {
        "type": "object",
        "properties": {
          "operationId": {
            "type": "string"
          },
          "runId": {
            "type": "string"
          },
          "token": {
            "type": "string"
          },
          "lane": {
            "type": "string",
            "enum": [
              "foreground",
              "background"
            ]
          },
          "cwd": {
            "type": "string"
          },
          "sessionDir": {
            "type": "string"
          },
          "sessionId": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ]
          },
          "prompt": {
            "type": "string"
          },
          "systemPrompt": {
            "type": "string"
          },
          "resources": {
            "type": "string",
            "enum": [
              "configured",
              "minimal"
            ]
          },
          "deadline": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ]
          },
          "model": {
            "type": "string"
          },
          "images": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "mime": {
                  "type": "string"
                },
                "base64": {
                  "type": "string"
                }
              },
              "required": [
                "mime",
                "base64"
              ],
              "additionalProperties": false
            }
          },
          "extraTools": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "searchTools": {
            "type": "boolean"
          },
          "tools": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "name": {
                  "type": "string"
                },
                "description": {
                  "type": "string"
                },
                "parameters": {
                  "type": "object",
                  "properties": {},
                  "required": [],
                  "additionalProperties": true
                },
                "reference": {
                  "type": "string"
                },
                "direct": {
                  "type": "boolean"
                },
                "minimumWaitSeconds": {
                  "type": "number"
                },
                "namespace": {
                  "type": "object",
                  "properties": {
                    "name": {
                      "type": "string"
                    },
                    "description": {
                      "type": "string"
                    }
                  },
                  "required": [
                    "name",
                    "description"
                  ],
                  "additionalProperties": false
                }
              },
              "required": [
                "name",
                "description",
                "parameters",
                "reference"
              ],
              "additionalProperties": false
            }
          },
          "hostPaths": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "providerOptions": {
            "type": "object",
            "properties": {},
            "required": [],
            "additionalProperties": true
          },
          "configurationRevision": {
            "type": "string"
          },
          "callbacks": {
            "type": "string"
          }
        },
        "required": [
          "operationId",
          "runId",
          "lane",
          "cwd",
          "sessionDir",
          "sessionId",
          "prompt",
          "systemPrompt",
          "resources",
          "deadline",
          "callbacks"
        ]
      },
      "visibility": [
        "kernel"
      ],
      "idempotent": false,
      "policy": "allow"
    },
    {
      "name": "status",
      "contract": "provider",
      "description": "status",
      "output": {
        "type": "object",
        "required": [
          "operationId",
          "outcome",
          "failure"
        ],
        "properties": {
          "operationId": {
            "type": "string"
          },
          "outcome": {
            "anyOf": [
              {
                "type": "object",
                "required": [
                  "outcome",
                  "sessionId",
                  "error"
                ],
                "properties": {
                  "outcome": {
                    "type": "string",
                    "enum": [
                      "finished",
                      "failed",
                      "timed_out",
                      "unavailable"
                    ]
                  },
                  "sessionId": {
                    "type": [
                      "string",
                      "null"
                    ]
                  },
                  "error": {
                    "type": [
                      "string",
                      "null"
                    ]
                  },
                  "stopEvidence": {
                    "type": "string",
                    "enum": [
                      "provider_idle",
                      "turn_cancelled"
                    ]
                  }
                },
                "additionalProperties": false
              },
              {
                "type": "null"
              }
            ]
          },
          "failure": {
            "type": "boolean"
          }
        },
        "additionalProperties": false
      },
      "parameters": {
        "type": "object",
        "properties": {
          "operationId": {
            "type": "string"
          }
        },
        "required": [
          "operationId"
        ]
      },
      "visibility": [
        "kernel"
      ],
      "idempotent": false,
      "readOnly": true,
      "policy": "allow"
    },
    {
      "name": "inject",
      "contract": "provider",
      "description": "inject",
      "output": {
        "type": "object",
        "required": [
          "accepted"
        ],
        "properties": {
          "accepted": {
            "type": "boolean",
            "const": true
          }
        },
        "additionalProperties": false
      },
      "parameters": {
        "type": "object",
        "properties": {
          "operationId": {
            "type": "string"
          },
          "message": {
            "type": "string"
          },
          "images": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "mime": {
                  "type": "string"
                },
                "base64": {
                  "type": "string"
                }
              },
              "required": [
                "mime",
                "base64"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "operationId",
          "message"
        ]
      },
      "visibility": [
        "kernel"
      ],
      "idempotent": false,
      "policy": "allow"
    },
    {
      "name": "abort",
      "contract": "provider",
      "description": "abort",
      "output": {
        "type": "object",
        "required": [
          "requested"
        ],
        "properties": {
          "requested": {
            "type": "boolean",
            "const": true
          }
        },
        "additionalProperties": false
      },
      "parameters": {
        "type": "object",
        "properties": {
          "operationId": {
            "type": "string"
          }
        },
        "required": [
          "operationId"
        ]
      },
      "visibility": [
        "kernel"
      ],
      "idempotent": false,
      "policy": "allow"
    },
    {
      "name": "release",
      "contract": "provider",
      "description": "release",
      "output": {
        "type": "object",
        "required": [
          "released"
        ],
        "properties": {
          "released": {
            "type": "boolean",
            "const": true
          }
        },
        "additionalProperties": false
      },
      "parameters": {
        "type": "object",
        "properties": {
          "operationId": {
            "type": "string"
          }
        },
        "required": [
          "operationId"
        ]
      },
      "visibility": [
        "kernel"
      ],
      "idempotent": false,
      "policy": "allow"
    },
    {
      "name": "transcript",
      "contract": "provider",
      "description": "transcript",
      "output": {
        "anyOf": [
          {
            "type": "array",
            "items": {
              "anyOf": [
                {
                  "type": "object",
                  "required": [
                    "at",
                    "kind",
                    "text"
                  ],
                  "properties": {
                    "id": {
                      "type": "string"
                    },
                    "messageId": {
                      "type": "string"
                    },
                    "at": {
                      "type": "string"
                    },
                    "kind": {
                      "type": "string",
                      "const": "text"
                    },
                    "text": {
                      "type": "string"
                    },
                    "thinking": {
                      "type": "boolean",
                      "const": true
                    },
                    "partial": {
                      "type": "boolean",
                      "const": true
                    }
                  },
                  "additionalProperties": false
                },
                {
                  "type": "object",
                  "required": [
                    "at",
                    "kind",
                    "inputDigest"
                  ],
                  "properties": {
                    "id": {
                      "type": "string"
                    },
                    "at": {
                      "type": "string"
                    },
                    "kind": {
                      "type": "string",
                      "const": "user"
                    },
                    "inputDigest": {
                      "type": "string"
                    }
                  },
                  "additionalProperties": false
                },
                {
                  "type": "object",
                  "required": [
                    "at",
                    "kind",
                    "tool",
                    "args"
                  ],
                  "properties": {
                    "id": {
                      "type": "string"
                    },
                    "messageId": {
                      "type": "string"
                    },
                    "at": {
                      "type": "string"
                    },
                    "kind": {
                      "type": "string",
                      "const": "tool"
                    },
                    "callId": {
                      "type": "string"
                    },
                    "tool": {
                      "type": "string"
                    },
                    "args": {
                      "type": "string"
                    },
                    "output": {
                      "type": "string"
                    },
                    "subagent": {
                      "type": "object",
                      "required": [
                        "version"
                      ],
                      "properties": {
                        "version": {
                          "type": "number",
                          "const": 1
                        }
                      },
                      "additionalProperties": true
                    }
                  },
                  "additionalProperties": false
                },
                {
                  "type": "object",
                  "required": [
                    "at",
                    "kind",
                    "tool",
                    "text",
                    "error"
                  ],
                  "properties": {
                    "id": {
                      "type": "string"
                    },
                    "at": {
                      "type": "string"
                    },
                    "kind": {
                      "type": "string",
                      "const": "result"
                    },
                    "callId": {
                      "type": "string"
                    },
                    "tool": {
                      "type": "string"
                    },
                    "text": {
                      "type": "string"
                    },
                    "error": {
                      "type": "boolean"
                    },
                    "batchDetails": {
                      "type": "object",
                      "required": [
                        "items",
                        "total",
                        "succeeded",
                        "failed"
                      ],
                      "properties": {
                        "items": {
                          "type": "array",
                          "items": {
                            "type": "object",
                            "required": [
                              "index",
                              "toolName",
                              "isError",
                              "resultText",
                              "truncated"
                            ],
                            "properties": {
                              "index": {
                                "type": "integer"
                              },
                              "toolName": {
                                "type": "string",
                                "enum": [
                                  "read",
                                  "grep",
                                  "find",
                                  "ls",
                                  "bash"
                                ]
                              },
                              "isError": {
                                "type": "boolean"
                              },
                              "resultText": {
                                "type": "string"
                              },
                              "truncated": {
                                "type": "boolean"
                              }
                            },
                            "additionalProperties": false
                          }
                        },
                        "total": {
                          "type": "integer"
                        },
                        "succeeded": {
                          "type": "integer"
                        },
                        "failed": {
                          "type": "integer"
                        }
                      },
                      "additionalProperties": false
                    },
                    "subagent": {
                      "type": "object",
                      "required": [
                        "version"
                      ],
                      "properties": {
                        "version": {
                          "type": "number",
                          "const": 1
                        }
                      },
                      "additionalProperties": true
                    }
                  },
                  "additionalProperties": false
                }
              ]
            }
          },
          {
            "type": "object",
            "required": [
              "items",
              "nextCursor",
              "gaps"
            ],
            "properties": {
              "items": {
                "type": "array",
                "items": {
                  "anyOf": [
                    {
                      "type": "object",
                      "required": [
                        "at",
                        "kind",
                        "text"
                      ],
                      "properties": {
                        "id": {
                          "type": "string"
                        },
                        "messageId": {
                          "type": "string"
                        },
                        "at": {
                          "type": "string"
                        },
                        "kind": {
                          "type": "string",
                          "const": "text"
                        },
                        "text": {
                          "type": "string"
                        },
                        "thinking": {
                          "type": "boolean",
                          "const": true
                        },
                        "partial": {
                          "type": "boolean",
                          "const": true
                        }
                      },
                      "additionalProperties": false
                    },
                    {
                      "type": "object",
                      "required": [
                        "at",
                        "kind",
                        "inputDigest"
                      ],
                      "properties": {
                        "id": {
                          "type": "string"
                        },
                        "at": {
                          "type": "string"
                        },
                        "kind": {
                          "type": "string",
                          "const": "user"
                        },
                        "inputDigest": {
                          "type": "string"
                        }
                      },
                      "additionalProperties": false
                    },
                    {
                      "type": "object",
                      "required": [
                        "at",
                        "kind",
                        "tool",
                        "args"
                      ],
                      "properties": {
                        "id": {
                          "type": "string"
                        },
                        "messageId": {
                          "type": "string"
                        },
                        "at": {
                          "type": "string"
                        },
                        "kind": {
                          "type": "string",
                          "const": "tool"
                        },
                        "callId": {
                          "type": "string"
                        },
                        "tool": {
                          "type": "string"
                        },
                        "args": {
                          "type": "string"
                        },
                        "output": {
                          "type": "string"
                        },
                        "subagent": {
                          "type": "object",
                          "required": [
                            "version"
                          ],
                          "properties": {
                            "version": {
                              "type": "number",
                              "const": 1
                            }
                          },
                          "additionalProperties": true
                        }
                      },
                      "additionalProperties": false
                    },
                    {
                      "type": "object",
                      "required": [
                        "at",
                        "kind",
                        "tool",
                        "text",
                        "error"
                      ],
                      "properties": {
                        "id": {
                          "type": "string"
                        },
                        "at": {
                          "type": "string"
                        },
                        "kind": {
                          "type": "string",
                          "const": "result"
                        },
                        "callId": {
                          "type": "string"
                        },
                        "tool": {
                          "type": "string"
                        },
                        "text": {
                          "type": "string"
                        },
                        "error": {
                          "type": "boolean"
                        },
                        "batchDetails": {
                          "type": "object",
                          "required": [
                            "items",
                            "total",
                            "succeeded",
                            "failed"
                          ],
                          "properties": {
                            "items": {
                              "type": "array",
                              "items": {
                                "type": "object",
                                "required": [
                                  "index",
                                  "toolName",
                                  "isError",
                                  "resultText",
                                  "truncated"
                                ],
                                "properties": {
                                  "index": {
                                    "type": "integer"
                                  },
                                  "toolName": {
                                    "type": "string",
                                    "enum": [
                                      "read",
                                      "grep",
                                      "find",
                                      "ls",
                                      "bash"
                                    ]
                                  },
                                  "isError": {
                                    "type": "boolean"
                                  },
                                  "resultText": {
                                    "type": "string"
                                  },
                                  "truncated": {
                                    "type": "boolean"
                                  }
                                },
                                "additionalProperties": false
                              }
                            },
                            "total": {
                              "type": "integer"
                            },
                            "succeeded": {
                              "type": "integer"
                            },
                            "failed": {
                              "type": "integer"
                            }
                          },
                          "additionalProperties": false
                        },
                        "subagent": {
                          "type": "object",
                          "required": [
                            "version"
                          ],
                          "properties": {
                            "version": {
                              "type": "number",
                              "const": 1
                            }
                          },
                          "additionalProperties": true
                        }
                      },
                      "additionalProperties": false
                    }
                  ]
                }
              },
              "nextCursor": {
                "type": [
                  "string",
                  "null"
                ]
              },
              "gaps": {
                "type": "array",
                "items": {
                  "type": "object",
                  "required": [
                    "reason"
                  ],
                  "properties": {
                    "reason": {
                      "type": "string"
                    }
                  },
                  "additionalProperties": false
                }
              }
            },
            "additionalProperties": false
          }
        ]
      },
      "parameters": {
        "type": "object",
        "properties": {
          "sessionDir": {
            "type": "string"
          },
          "limit": {
            "type": "number"
          },
          "runId": {
            "type": "string"
          },
          "page": {
            "type": "boolean"
          },
          "cursor": {
            "type": "string"
          }
        },
        "required": [
          "sessionDir",
          "limit"
        ]
      },
      "visibility": [
        "kernel"
      ],
      "idempotent": false,
      "readOnly": true,
      "policy": "allow"
    },
    {
      "name": "inspect",
      "contract": "provider",
      "description": "inspect",
      "output": {
        "type": "object",
        "required": [
          "query",
          "version",
          "data"
        ],
        "properties": {
          "query": {
            "type": "string"
          },
          "version": {
            "type": "integer"
          },
          "data": {
            "type": "object",
            "additionalProperties": true
          }
        },
        "additionalProperties": false
      },
      "parameters": {
        "type": "object",
        "properties": {
          "query": {
            "type": "string"
          },
          "version": {
            "type": "number"
          },
          "args": {
            "type": "object",
            "properties": {},
            "required": [],
            "additionalProperties": true
          },
          "operationId": {
            "type": "string"
          },
          "configurationRevision": {
            "type": "string"
          }
        },
        "required": [
          "query",
          "version"
        ]
      },
      "visibility": [
        "kernel"
      ],
      "idempotent": false,
      "readOnly": true,
      "policy": "allow"
    },
    {
      "name": "settings",
      "description": "Check Antigravity CLI and authentication",
      "output": {
        "type": "object",
        "required": [
          "version",
          "sections",
          "values",
          "banners"
        ],
        "properties": {
          "version": {
            "type": "number",
            "const": 1
          },
          "sections": {
            "type": "array",
            "items": {
              "type": "object",
              "required": [
                "id",
                "title",
                "fields"
              ],
              "properties": {
                "id": {
                  "type": "string"
                },
                "title": {
                  "type": "string"
                },
                "fields": {
                  "type": "array",
                  "items": {
                    "type": "object",
                    "properties": {},
                    "additionalProperties": true
                  }
                }
              },
              "additionalProperties": false
            }
          },
          "values": {
            "type": "object",
            "properties": {},
            "additionalProperties": false
          },
          "banners": {
            "type": "array",
            "items": {
              "type": "object",
              "required": [
                "tone",
                "text"
              ],
              "properties": {
                "tone": {
                  "type": "string",
                  "enum": [
                    "warning",
                    "success"
                  ]
                },
                "text": {
                  "type": "string"
                }
              },
              "additionalProperties": false
            }
          }
        },
        "additionalProperties": false
      },
      "parameters": {
        "type": "object",
        "properties": {
          "action": {
            "type": "string"
          }
        },
        "required": []
      },
      "agentTool": false,
      "visibility": [
        "owner"
      ],
      "idempotent": false,
      "readOnly": true,
      "policy": "allow"
    }
  ],
  "keepAlive": true,
  "register": true,
  "content": false,
  "uses": [
    "agent.register",
    "runtime-callback.event",
    "runtime-callback.before-agent-start",
    "tool-delegation.invoke"
  ],
  "admin": false,
  "packages": [],
  "secrets": [],
  "effects": [
    "network"
  ],
  "params": {},
  "data": {
    "schema": 1
  },
  "tests": [
    "test-entry.ts"
  ],
  "metadata": {
    "schema": 1,
    "title": "Antigravity",
    "titleZh": "Antigravity",
    "description": "通过本机 Antigravity CLI 运行对话。",
    "descriptionEn": "Run conversations through a local Antigravity CLI.",
    "category": "Providers",
    "categoryZh": "执行提供方",
    "icon": "terminal"
  }
};
