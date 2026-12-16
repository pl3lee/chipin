package signincode

type VerifyResult int

const (
	VerifyCorrect VerifyResult = iota
	VerifyWrong
	VerifyExpired
)

type LimitResult int

const (
	LimitAllowed LimitResult = iota
	LimitRefused
)
