package shared

import "github.com/danielgtaylor/huma/v2"

const (
	ExampleUserID        = "019d37b7-0001-7aaa-8aaa-000000000001"
	ExampleNextCursor    = "eyJjcmVhdGVkX2F0IjoiMjAyNi0wMy0zMFQxMDowMDowMFoiLCJpZCI6IjAxOWQzN2I4LTAwMDItN2FhYS04YWFhLTAwMDAwMDAwMDAxMCJ9"
	ExampleSessionBearer = "Bearer chs_session_example"
)

type OpenAPIExample struct {
	Request    any
	Response   any
	Parameters map[string]any
}

// WithOpenAPIExample attaches an example to a Huma operation. Huma has no
// first-class example field, so ApplyOpenAPIExamples copies the attached value
// into the generated document at the end of route registration.
func WithOpenAPIExample(example OpenAPIExample) func(*huma.Operation) {
	return func(operation *huma.Operation) {
		if operation.Metadata == nil {
			operation.Metadata = map[string]any{}
		}
		operation.Metadata["openapi_example"] = example
	}
}

func ApplyOpenAPIExamples(api huma.API) {
	for _, item := range api.OpenAPI().Paths {
		for _, operation := range operationsForPath(item) {
			if operation == nil {
				continue
			}
			example, ok := operation.Metadata["openapi_example"].(OpenAPIExample)
			if !ok {
				continue
			}

			addParameterExamples(operation, example.Parameters)
			addRequestBodyExample(operation, example.Request)
			addResponseExample(operation, example.Response)
		}
	}
}

func operationsForPath(item *huma.PathItem) []*huma.Operation {
	if item == nil {
		return nil
	}

	return []*huma.Operation{
		item.Get,
		item.Put,
		item.Post,
		item.Delete,
		item.Options,
		item.Head,
		item.Patch,
		item.Trace,
	}
}

func addParameterExamples(operation *huma.Operation, examples map[string]any) {
	if operation == nil {
		return
	}
	if len(operation.Parameters) == 0 {
		return
	}

	for _, parameter := range operation.Parameters {
		if parameter == nil || parameter.Example != nil {
			continue
		}

		if example, ok := examples[parameter.Name]; ok {
			parameter.Example = example
			continue
		}

		if parameter.Name == "Authorization" {
			parameter.Example = ExampleSessionBearer
		}
	}
}

func addRequestBodyExample(operation *huma.Operation, example any) {
	if operation == nil {
		return
	}
	if example == nil || operation.RequestBody == nil {
		return
	}

	for _, mediaType := range operation.RequestBody.Content {
		if mediaType == nil {
			continue
		}

		mediaType.Examples = map[string]*huma.Example{
			"default": {
				Summary: "Example request",
				Value:   example,
			},
		}
		return
	}
}

func addResponseExample(operation *huma.Operation, example any) {
	if operation == nil {
		return
	}
	if example == nil || operation.Responses == nil {
		return
	}

	response := operation.Responses["200"]
	if response == nil {
		return
	}

	for _, mediaType := range response.Content {
		if mediaType == nil {
			continue
		}

		mediaType.Examples = map[string]*huma.Example{
			"default": {
				Summary: "Example response",
				Value:   example,
			},
		}
		return
	}
}
