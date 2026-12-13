package observability

import (
	"path"
	"runtime"
	"strconv"
	"strings"
)

// StackFrames returns the current goroutine's frames as function name,
// file basename and line only, with no arguments or full paths.
func StackFrames() string {
	pcs := make([]uintptr, 32)
	count := runtime.Callers(2, pcs)
	frames := runtime.CallersFrames(pcs[:count])
	lines := make([]string, 0, count)
	for {
		frame, more := frames.Next()
		if frame.Function != "" && strings.HasSuffix(frame.File, ".go") {
			lines = append(lines, frame.Function+" "+path.Base(frame.File)+":"+strconv.Itoa(frame.Line))
		}
		if !more {
			break
		}
	}
	return strings.Join(lines, "\n")
}

func isSafeStack(stack string) bool {
	if stack == "" {
		return false
	}
	for _, line := range strings.Split(stack, "\n") {
		fields := strings.Fields(line)
		if len(fields) != 2 {
			return false
		}
		fileLine := fields[1]
		idx := strings.LastIndex(fileLine, ":")
		if idx <= 0 {
			return false
		}
		base := fileLine[:idx]
		if strings.Contains(base, "/") || strings.Contains(base, "\\") || !strings.HasSuffix(base, ".go") {
			return false
		}
		if _, err := strconv.Atoi(fileLine[idx+1:]); err != nil {
			return false
		}
	}
	return true
}
